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
    $raw = & nvidia-smi --query-gpu=utilization.gpu,temperature.gpu,name --format=csv,noheader,nounits 2>$null
    if (-not $raw) { return $null }
    $line = @($raw)[0]
    if (-not $line) { return $null }
    $parts = $line -split ','
    if ($parts.Count -lt 3) { return $null }
    return [ordered]@{
        load = [double]($parts[0].Trim())
        temp = [double]($parts[1].Trim())
        name = $parts[2].Trim()
    }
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

while ($true) {
    $out = [ordered]@{
        cpuTemp = $null
        cpuName = $cpuName
        gpuLoad = $null
        gpuTemp = $null
        gpuName = $cachedGpuName
        source  = 'none'
        netDown = $null   # 每秒下載幾個位元組
        netUp   = $null   # 每秒上傳幾個位元組
    }

    $out.cpuTemp = Get-CpuTemperature

    $net = Get-NetSpeed
    if ($net) {
        $out.netDown = $net.down
        $out.netUp = $net.up
    }

    $nv = Get-GpuFromNvidiaSmi
    if ($nv) {
        $out.gpuLoad = $nv.load
        $out.gpuTemp = $nv.temp
        if ($nv.name) { $out.gpuName = $nv.name }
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
    }

    try { [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress -Depth 3)) } catch {}
    try { [Console]::Out.Flush() } catch {}

    Start-Sleep -Milliseconds $IntervalMs
}
