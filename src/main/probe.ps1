# probe.ps1 — 常駐取樣程序，每隔 IntervalMs 輸出一行 JSON 給 Electron 主程序讀取。
#
# 設計目標：在「大部分的 Windows 電腦」上都能跑，因此
#   * 只用 Windows 內建的東西（CIM/WMI、效能計數器），不裝任何驅動或套件
#   * 效能計數器名稱會依系統語言在地化，所以用登錄檔把英文名字翻成當地名字
#   * 任何一項抓不到就回 $null，讓前端顯示 N/A，絕不讓整支程式掛掉
param(
    [int]$IntervalMs = 2000
)

$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

# ---------------------------------------------------------------- 效能計數器在地化

$script:CounterMap = $null

function Initialize-CounterMap {
    # Perflib\009 永遠是英文；Perflib\CurrentLanguage 是目前系統語言。
    # 兩邊都是 [索引, 名稱, 索引, 名稱, ...] 的字串陣列，靠索引對起來即可。
    $eng = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Perflib\009' -Name Counter).Counter
    $loc = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Perflib\CurrentLanguage' -Name Counter).Counter
    if (-not $eng) { return }

    $idToLoc = @{}
    if ($loc) {
        for ($i = 0; $i -lt ($loc.Count - 1); $i += 2) { $idToLoc[$loc[$i]] = $loc[$i + 1] }
    }

    $map = @{}
    for ($i = 0; $i -lt ($eng.Count - 1); $i += 2) {
        $id = $eng[$i]
        $name = $eng[$i + 1]
        if ([string]::IsNullOrWhiteSpace($name)) { continue }
        $key = $name.ToLowerInvariant()
        if (-not $map.ContainsKey($key)) {
            if ($idToLoc.ContainsKey($id)) { $map[$key] = $idToLoc[$id] } else { $map[$key] = $name }
        }
    }
    $script:CounterMap = $map
}

function Get-LocalCounterName([string]$EnglishName) {
    if ($script:CounterMap) {
        $key = $EnglishName.ToLowerInvariant()
        if ($script:CounterMap.ContainsKey($key)) { return $script:CounterMap[$key] }
    }
    return $EnglishName
}

# ---------------------------------------------------------------- 能力偵測（只做一次）

Initialize-CounterMap

$hasNvidiaSmi = $null -ne (Get-Command nvidia-smi -ErrorAction SilentlyContinue)

# LibreHardwareMonitor / OpenHardwareMonitor 如果正在背景執行，會開一個 WMI namespace，
# 那是 Windows 上唯一能穩定拿到桌機 CPU/GPU 溫度的免驅動方式。
$hwmNamespace = $null
foreach ($ns in @('root/LibreHardwareMonitor', 'root/OpenHardwareMonitor')) {
    if (Get-CimInstance -Namespace $ns -ClassName Sensor -ErrorAction SilentlyContinue | Select-Object -First 1) {
        $hwmNamespace = $ns
        break
    }
}

$gpuCounterPath = '\{0}(*)\{1}' -f (Get-LocalCounterName 'GPU Engine'), (Get-LocalCounterName 'Utilization Percentage')
$gpuFailures = 0                      # GPU 計數器連續讀不到幾次
$gpuRetryAt = [datetime]::MinValue    # 連續讀不到太多次時，先暫停到這個時間再試

# ---------------------------------------------------------------- 各項取樣

function Get-CpuTemperature {
    # 1) LibreHardwareMonitor / OpenHardwareMonitor
    if ($hwmNamespace) {
        $s = Get-CimInstance -Namespace $hwmNamespace -ClassName Sensor -ErrorAction SilentlyContinue |
            Where-Object { $_.SensorType -eq 'Temperature' -and $_.Identifier -like '*cpu*' }
        if ($s) {
            $pkg = $s | Where-Object { $_.Name -match 'Package|Total|CPU' } | Select-Object -First 1
            if (-not $pkg) { $pkg = $s | Select-Object -First 1 }
            if ($pkg) { return [math]::Round([double]$pkg.Value, 1) }
        }
    }

    # 2) ACPI 熱區。筆電通常有，桌機常常沒有 —— 沒有就回 null。
    $tz = Get-CimInstance -Namespace 'root/wmi' -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction SilentlyContinue
    if ($tz) {
        $k = ($tz | Measure-Object -Property CurrentTemperature -Maximum).Maximum
        if ($k -gt 0) {
            $c = ($k / 10.0) - 273.15
            if ($c -gt 0 -and $c -lt 150) { return [math]::Round($c, 1) }
        }
    }

    return $null
}

function Get-GpuFromNvidiaSmi {
    if (-not $hasNvidiaSmi) { return $null }
    $raw = & nvidia-smi --query-gpu=utilization.gpu,temperature.gpu,memory.used,memory.total,name --format=csv,noheader,nounits 2>$null
    if (-not $raw) { return $null }
    $line = @($raw)[0]
    if (-not $line) { return $null }
    $parts = $line -split ','
    if ($parts.Count -lt 5) { return $null }
    # 用不分語言的格式讀數字（有些語言的小數點是逗號）；讀不到（例如 [N/A]）就是 null
    $num = {
        param($s)
        $v = 0.0
        if ([double]::TryParse($s.Trim(), [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$v)) { $v } else { $null }
    }
    $result = [ordered]@{
        load     = & $num $parts[0]
        temp     = & $num $parts[1]
        vramUsed = $null
        vramTotal = $null
        name     = ($parts[4..($parts.Count - 1)] -join ',').Trim()
    }
    # nvidia-smi 的記憶體單位是 MiB
    $used = & $num $parts[2]
    $total = & $num $parts[3]
    if ($null -ne $used -and $total -gt 0) {
        $result.vramUsed = [math]::Round($used * 1MB)
        $result.vramTotal = [math]::Round($total * 1MB)
    }
    return $result
}

# 顯示卡記憶體（沒有 N 卡時）：總量從登錄檔的驅動資訊讀，用了多少讀 GPU Adapter Memory 計數器。
# 只算目前裝著的顯示卡（Win32_VideoController 列出來的），換掉的舊顯卡留在登錄檔裡的資料不算。
# 有好幾張顯示卡時取最大的那張：通常就是獨立顯卡，它用掉的專用記憶體也最多。
function Get-VramTotal {
    $max = 0
    foreach ($c in Get-CimInstance -ClassName Win32_VideoController -ErrorAction SilentlyContinue) {
        if (-not $c.PNPDeviceID) { continue }
        # 裝置的 Driver 欄位指到它在顯示卡類別底下的那一個機碼（例如 {4d36e968-…}\0001）
        $drv = (Get-ItemProperty -LiteralPath "HKLM:\SYSTEM\CurrentControlSet\Enum\$($c.PNPDeviceID)" -Name Driver -ErrorAction SilentlyContinue).Driver
        if (-not $drv) { continue }
        $p = Get-ItemProperty -LiteralPath "HKLM:\SYSTEM\CurrentControlSet\Control\Class\$drv" -ErrorAction SilentlyContinue
        if (-not $p) { continue }
        $v = $p.'HardwareInformation.qwMemorySize'
        if ($null -eq $v) {
            # 舊的驅動只有 4 個位元組的 MemorySize（可能是數字也可能是 byte 陣列）
            $m = $p.'HardwareInformation.MemorySize'
            if ($m -is [byte[]] -and $m.Length -ge 4) { $v = [BitConverter]::ToUInt32($m, 0) } elseif ($m) { $v = $m }
        }
        if ($v -is [byte[]] -and $v.Length -ge 8) { $v = [BitConverter]::ToUInt64($v, 0) }
        try { $v = [double]$v } catch { continue }
        if ($v -gt $max) { $max = $v }
    }
    if ($max -lt 512MB) { return $null }
    return $max
}

$script:vramTotal = Get-VramTotal
$script:vramCategory = $null
$script:vramSeen = $false                  # 讀到過大於 0 的用量（確定是獨立顯卡）
$script:vramFailures = 0
$script:vramRetryAt = [datetime]::MinValue

function Get-VramUsedFromCounter {
    if (-not $script:vramTotal) { return $null }
    if ((Get-Date) -lt $script:vramRetryAt) { return $null }
    # Get-Counter 每次都要等 1 秒，這裡直接用 .NET 讀計數器的原始值（約 5 ms，只有第一次載入要幾秒）；
    # .NET 認得英文的計數器名稱，不用翻成當地語言
    if (-not $script:vramCategory) {
        try {
            if (-not [System.Diagnostics.PerformanceCounterCategory]::Exists('GPU Adapter Memory')) { throw 'none' }
            $script:vramCategory = New-Object System.Diagnostics.PerformanceCounterCategory('GPU Adapter Memory')
        }
        catch {
            # 沒有這個計數器（太舊的 Windows）就不再試了
            $script:vramTotal = $null
            return $null
        }
    }
    $max = $null
    try {
        $data = $script:vramCategory.ReadCategory()['dedicated usage']
        if ($data) { $max = ($data.Values | Measure-Object -Property RawValue -Maximum).Maximum }
    }
    catch {}
    if ($null -eq $max) {
        # 一時讀不到（例如剛從睡眠恢復）：跟 GPU 使用率一樣，連續 3 次才暫停 30 秒再試，不會永遠放棄
        $script:vramFailures++
        if ($script:vramFailures -ge 3) {
            $script:vramFailures = 0
            $script:vramRetryAt = (Get-Date).AddSeconds(30)
        }
        return $null
    }
    $script:vramFailures = 0
    # 內顯的驅動也會在登錄檔寫一個大小（例如 Intel 寫 1 GB），但專用記憶體一直用 0；
    # 獨立顯卡光是畫桌面就會用掉幾百 MB。所以要讀到過大於 0 才算數，之後就算閒置斷電變成 0 也照樣顯示，
    # 混合顯卡的筆電才不會一下出現、一下消失
    if ($max -gt 0) { $script:vramSeen = $true }
    if (-not $script:vramSeen) { return $null }
    return [math]::Round([double]$max)
}

# 電池：用 Windows 的電源狀態（GetSystemPowerStatus），不經過 WMI，每次不到 1 毫秒。
# 桌機沒有電池就是 null，介面上整個不顯示。
$script:powerStatusOk = $true
try { Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop } catch { $script:powerStatusOk = $false }

function Get-Battery {
    if (-not $script:powerStatusOk) { return $null }
    try { $s = [System.Windows.Forms.SystemInformation]::PowerStatus } catch { return $null }
    $flags = [int]$s.BatteryChargeStatus
    if (($flags -band 128) -or $flags -eq 255) { return $null }   # 128 = 沒有電池、255 = 不知道
    $pct = [double]$s.BatteryLifePercent                            # 0～1，讀不到是 255
    if ($pct -lt 0 -or $pct -gt 1) { return $null }
    return [ordered]@{ level = [math]::Round($pct * 100); plugged = ($s.PowerLineStatus -eq 'Online') }
}

# 最吃 CPU 的程式：一次讀出所有程式的「% Processor Time」計數器（累計用了多少 CPU 時間，100 奈秒為單位），
# 跟上一輪相減。用計數器而不是一個一個程式去問，是因為一般權限問不到系統服務（防毒、svchost、Windows Update），
# 而它們常常正是最吃 CPU 的；一次讀全部也只要幾毫秒（第一次載入要幾秒）。
# 同名的加在一起（例如瀏覽器的很多個分頁）；這一輪才出現的程式下一輪才會算到。
$script:procCategory = $null
$script:procLast = $null
$script:procClock = [System.Diagnostics.Stopwatch]::StartNew()
$cpuCount = [Math]::Max(1, [Environment]::ProcessorCount)

function Get-TopCpu {
    try {
        if (-not $script:procCategory) { $script:procCategory = New-Object System.Diagnostics.PerformanceCounterCategory('Process') }
        $data = $script:procCategory.ReadCategory()
    }
    catch { return $null }
    $ms = $script:procClock.Elapsed.TotalMilliseconds
    $times = $data['% processor time']
    $ids = $data['id process']
    if (-not $times -or -not $ids) { return $null }

    $now = @{}
    foreach ($t in $times.Values) {
        $inst = $t.InstanceName
        if ($inst -eq '_Total' -or $inst -eq 'Idle') { continue }   # 合計、系統閒置不是真的程式
        $idData = $ids[$inst]
        if (-not $idData) { continue }
        $name = $inst -replace '#\d+$', ''   # 同名的程式是 chrome、chrome#1、chrome#2…
        $now[[long]$idData.RawValue] = @($name, [double]$t.RawValue)
    }
    $last = $script:procLast
    $script:procLast = @{ at = $ms; procs = $now }
    if (-not $last) { return $null }
    $elapsed = $ms - $last.at
    if ($elapsed -le 0) { return $null }

    $byName = @{}
    foreach ($id in $now.Keys) {
        $before = $last.procs[$id]
        if (-not $before -or $before[0] -ne $now[$id][0]) { continue }   # 新的程式，或同一個編號換人用了
        $d = ($now[$id][1] - $before[1]) / 10000.0   # 100 奈秒 → 毫秒
        if ($d -le 0) { continue }
        $name = $now[$id][0]
        if ($byName.ContainsKey($name)) { $byName[$name] += $d } else { $byName[$name] = $d }
    }
    $top = $byName.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 3 | ForEach-Object {
        [ordered]@{ name = $_.Key; cpu = [math]::Round([math]::Min(100, $_.Value / $elapsed / $cpuCount * 100), 1) }
    }
    return @($top | Where-Object { $_.cpu -ge 0.1 })
}

function Get-GpuFromHwm {
    if (-not $hwmNamespace) { return $null }
    $sensors = Get-CimInstance -Namespace $hwmNamespace -ClassName Sensor -ErrorAction SilentlyContinue |
        Where-Object { $_.Identifier -like '*gpu*' }
    if (-not $sensors) { return $null }

    $load = $sensors | Where-Object { $_.SensorType -eq 'Load' -and $_.Name -match 'Core|GPU' } | Select-Object -First 1
    $temp = $sensors | Where-Object { $_.SensorType -eq 'Temperature' -and $_.Name -match 'Core|GPU' } | Select-Object -First 1
    if (-not $load -and -not $temp) { return $null }

    $result = [ordered]@{ load = $null; temp = $null; name = $null }
    if ($load) { $result.load = [math]::Round([double]$load.Value, 1) }
    if ($temp) { $result.temp = [math]::Round([double]$temp.Value, 1) }
    return $result
}

function Get-GpuLoadFromCounter {
    # Windows 10/11 內建的 GPU Engine 計數器，不分廠牌（NVIDIA / AMD / Intel 都有）。
    # 每個 engine 各自算一條，把同一種 engtype 加總後取最大值，數字才會接近工作管理員。
    if ((Get-Date) -lt $script:gpuRetryAt) { return $null }
    # -MaxSamples 2 會回傳兩組取樣，直接取 .CounterSamples 會把兩組攤平在一起、加總後變成兩倍，所以只用最後一組。
    $sets = @(Get-Counter -Counter $gpuCounterPath -SampleInterval 1 -MaxSamples 2 -ErrorAction SilentlyContinue)
    $samples = $null
    if ($sets.Count -gt 0) { $samples = $sets[-1].CounterSamples }
    if (-not $samples) {
        # 偶爾會讀不到（例如剛從睡眠恢復），不能讀不到一次就永遠不讀，不然要重開程式才會恢復。
        # 連續讀不到 3 次才暫停 30 秒再試，沒有這個計數器的電腦才不會每一輪都白等兩秒。
        $script:gpuFailures++
        if ($script:gpuFailures -ge 3) {
            $script:gpuFailures = 0
            $script:gpuRetryAt = (Get-Date).AddSeconds(30)
        }
        return $null
    }
    $script:gpuFailures = 0

    $byType = @{}
    foreach ($s in $samples) {
        if ($s.InstanceName -match 'engtype_(\w+)') {
            $type = $Matches[1]
            if (-not $byType.ContainsKey($type)) { $byType[$type] = 0.0 }
            $byType[$type] += [double]$s.CookedValue
        }
    }
    if ($byType.Count -eq 0) { return $null }

    $max = ($byType.Values | Measure-Object -Maximum).Maximum
    if ($max -lt 0) { $max = 0 }
    if ($max -gt 100) { $max = 100 }
    return [math]::Round($max, 1)
}

function Get-GpuName {
    $c = Get-CimInstance -ClassName Win32_VideoController -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -and $_.Name -notmatch 'Remote|Basic Display|Meta|Virtual' } |
        Select-Object -First 1
    if ($c) { return $c.Name }
    return $null
}

# 網速：把實體網卡（有線、Wi-Fi）累計收發的位元組數，跟上一輪相減再除以經過的時間。
# 只問 Windows 網卡的統計數字，不會自己連到任何地方。
# 虛擬網卡（VirtualBox、Hyper-V、VPN）不算，不然同一份流量會被算兩次。
$script:netNames = @()
$script:netNamesAt = [datetime]::MinValue   # 到這個時間重新查一次有哪些網卡連著
$script:netLast = $null                     # 上一輪的累計數字
$script:netClock = [System.Diagnostics.Stopwatch]::StartNew()

function Get-NetSpeed {
    if ((Get-Date) -ge $script:netNamesAt) {
        # 插拔網路線、換 Wi-Fi 才會變，不用每一輪都查
        $script:netNames = @(Get-NetAdapter -Physical -ErrorAction SilentlyContinue |
            Where-Object { $_.Status -eq 'Up' } | ForEach-Object { $_.Name } | Sort-Object)
        $script:netNamesAt = (Get-Date).AddSeconds(30)
    }
    if ($script:netNames.Count -eq 0) { $script:netLast = $null; return $null }

    $stats = @(Get-NetAdapterStatistics -Name $script:netNames -ErrorAction SilentlyContinue)
    if ($stats.Count -eq 0) { $script:netLast = $null; return $null }
    $now = [ordered]@{
        key = $script:netNames -join '|'
        rx  = [double](($stats | Measure-Object -Property ReceivedBytes -Sum).Sum)
        tx  = [double](($stats | Measure-Object -Property SentBytes -Sum).Sum)
        ms  = $script:netClock.Elapsed.TotalMilliseconds
    }
    $last = $script:netLast
    $script:netLast = $now

    # 第一輪、網卡換了、或計數器歸零（停用再啟用網卡）時沒有可以比的，這一輪先不顯示
    if (-not $last -or $last.key -ne $now.key) { return $null }
    $sec = ($now.ms - $last.ms) / 1000.0
    if ($sec -le 0 -or $now.rx -lt $last.rx -or $now.tx -lt $last.tx) { return $null }
    return [ordered]@{
        down = [math]::Round(($now.rx - $last.rx) / $sec)
        up   = [math]::Round(($now.tx - $last.tx) / $sec)
    }
}

# ---------------------------------------------------------------- 主迴圈

$cachedGpuName = Get-GpuName
$cpuName = (Get-CimInstance -ClassName Win32_Processor -ErrorAction SilentlyContinue | Select-Object -First 1).Name
$null = Get-NetSpeed   # 先記一次起點，第一行輸出就有網速可以算
$round = 0

while ($true) {
    $round++
    $out = [ordered]@{
        cpuTemp = $null
        cpuName = $cpuName
        gpuLoad = $null
        gpuTemp = $null
        gpuName = $cachedGpuName
        source  = 'none'
        netDown = $null   # 每秒下載幾個位元組
        netUp   = $null   # 每秒上傳幾個位元組
        vramUsed  = $null # 顯示卡記憶體用了幾個位元組
        vramTotal = $null
        batteryLevel   = $null # 電池剩幾 %，沒有電池是 null
        batteryPlugged = $null # 有沒有接著電源
        topCpu  = $null   # 最吃 CPU 的三個程式 [{ name, cpu }]
    }

    $out.cpuTemp = Get-CpuTemperature

    $net = Get-NetSpeed
    if ($net) {
        $out.netDown = $net.down
        $out.netUp = $net.up
    }

    $bat = Get-Battery
    if ($bat) {
        $out.batteryLevel = $bat.level
        $out.batteryPlugged = $bat.plugged
    }

    # 最吃 CPU 的程式、顯示卡記憶體第一次載入計數器要幾秒，等第一行輸出之後再開始（見迴圈最後）
    if ($round -gt 1) {
        $top = Get-TopCpu
        if ($top) { $out.topCpu = @($top) }
    }

    $nv = Get-GpuFromNvidiaSmi
    if ($nv) {
        $out.gpuLoad = $nv.load
        $out.gpuTemp = $nv.temp
        if ($nv.name) { $out.gpuName = $nv.name }
        $out.vramUsed = $nv.vramUsed
        $out.vramTotal = $nv.vramTotal
        $out.source = 'nvidia-smi'
    }
    else {
        $hwm = Get-GpuFromHwm
        if ($hwm) {
            $out.gpuLoad = $hwm.load
            $out.gpuTemp = $hwm.temp
            $out.source = 'hwmonitor'
        }
        if ($null -eq $out.gpuLoad) {
            $out.gpuLoad = Get-GpuLoadFromCounter
            if ($null -ne $out.gpuLoad) { $out.source = 'perfcounter' }
        }
        if ($round -gt 1) {
            $used = Get-VramUsedFromCounter
            if ($null -ne $used) {
                $out.vramUsed = $used
                $out.vramTotal = $script:vramTotal
            }
        }
    }

    try { [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress -Depth 3)) } catch {}
    try { [Console]::Out.Flush() } catch {}

    if ($round -eq 1) {
        # 第一行已經送出去了，這時候才載入比較慢的計數器，順便記下最吃 CPU 的起點
        $null = Get-TopCpu
        if (-not $nv) { $null = Get-VramUsedFromCounter }
    }

    Start-Sleep -Milliseconds $IntervalMs
}
