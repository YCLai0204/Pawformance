# 開發筆記

給要改程式的人看的：怎麼跑、怎麼打包、資料從哪裡來、各個功能怎麼做的。使用說明見 [README](../README.md)，每隻動物的動作見 [mascots.md](mascots.md)。

- [開發環境](#開發環境)
- [專案結構](#專案結構)
- [新增一隻動物](#新增一隻動物)
- [數據是從哪裡來的](#數據是從哪裡來的)
- [視窗與滑鼠](#視窗與滑鼠)
- [繪圖方式（GPU 用量）](#繪圖方式gpu-用量)
- [讀鍵盤、前景程式與閒置時間](#讀鍵盤前景程式與閒置時間)
- [設定視窗](#設定視窗)
- [冒險模式](#冒險模式)
- [開機時自動啟動](#開機時自動啟動)
- [右下角的小圖示](#右下角的小圖示)
- [圖示](#圖示)

---

## 開發環境

只需要 [Node.js](https://nodejs.org/)（18 以上）。**不需要 Python、不需要編譯器、不需要管理員權限，也沒有任何原生套件要編譯** —— 這是刻意的，為了讓它在大部分電腦上都裝得起來，打包後的 exe 也能在別台電腦上直接打開。

```bash
npm install
npm start
```

改完程式跑 `npm test`：語法檢查、造型包測試、冒險引擎測試、探測程式測試、暫存副本清理測試，全部約 20～30 秒，每一段最後印「全部通過」，有一段失敗就停下來。推到 GitHub 的 main 或開 pull request 時，GitHub 會在 Windows 機器上自動跑一次同樣的 `npm test`（`.github/workflows/test.yml`），結果在專案頁的 Actions 分頁。GitHub 的機器沒有顯示卡、讀不到溫度，所以探測程式測試只檢查格式，不檢查數值；畫面、動畫、打包後的 exe 還是要自己開來看。

用 `npm start` 跑的時候，設定視窗會多一頁**測試**：可以直接觸發各種彩蛋和小動作（假裝打字、假裝閒置、假裝在休閒），也可以「呼叫所有生物」把其他動物都叫到工具列上一起做，不用一隻一隻切換。打包後的 exe 看不到這一頁。

### `npm start` 出現 `Cannot read properties of undefined (reading 'requestSingleInstanceLock')`

你八成是在 **VS Code 的整合式終端機**裡跑的。VS Code 會設一個 `ELECTRON_RUN_AS_NODE=1` 環境變數並傳給子程序，它會讓 electron 退化成普通的 Node，`require('electron')` 就拿不到模組。清掉它再跑：

```powershell
$env:ELECTRON_RUN_AS_NODE = $null
npm start
```

換一個獨立的 PowerShell 視窗跑也可以。打包出來的 exe 也會被這個變數影響（直接結束、沒有任何訊息），在 VS Code 終端機裡測 exe 前一樣要先清掉。

### 打包成單一 exe

```bash
npm run dist
```

產生的 `dist\Pawformance <版本>.exe`（約 70 MB）是免安裝的可攜檔，複製到別台 Windows 電腦上雙擊就能跑。

#### 解壓到哪裡、舊的副本怎麼清

portable exe 每次打開都會把整個程式（約 270 MB）解壓到暫存資料夾再執行，程式結束時才刪掉。直接關機、程式被強制結束的話不會刪，資料夾就留下來。

- **1.7.0 以前**：資料夾名稱是每次打包換一個（27 個英數字，例如 `%TEMP%\3NH5sOOuboEqPXiuRj4EJSbl7NC`），每用過一個版本就可能多留一份 270 MB。
- **之後**：`package.json` 的 `build.portable.unpackDirName` 固定成 `Pawformance`，每一版都解壓到 `%TEMP%\Pawformance`，最多只有一份。系統匣圖示的路徑也不會再換，在 Windows 設定裡選的「直接顯示 / 收進 ^」升版後還在。
- **以前留下的**：`src/main/temp-cleanup.js` 在啟動 30 秒後清掉。只刪直接在 `%TEMP%` 底下、名稱是 27 個英數字、裡面有 `Pawformance.exe` 或 `Monitor-CPU.exe` 和 `resources\app.asar`、而且 `app.asar` 的檔案清單裡有 `crab.js` 和 `tray-icon.js`（第一版就有的檔案）的資料夾，正在跑的這份不刪。不看 `probe.ps1` 這類檔案在不在：程式開著時再點一次 exe，啟動器會把沒鎖住的檔案都刪掉，留下來的不完整副本也要認得出來。

舊版還開著的話不能刪，不然會刪到一半讓它壞掉。Windows 允許把正在執行的程式所在的資料夾改名，所以不能用「改名失敗」判斷；改用寫入模式打開 exe，正在執行的 exe 一定打不開，打不開就跳過。確定沒人用之後先改名成 `<名稱>.pawformance-old` 再刪，刪到一半失敗的話下次啟動再刪。

檔案操作要用 Electron 的 `original-fs`，不能用一般的 `fs`：Electron 的 `fs` 把 `.asar` 當成資料夾，光是檢查 `app.asar` 在不在就會把它打開而且一直開著，之後整個資料夾改不了名也刪不掉（`EPERM`）。這只有在打包後的 exe 裡才會發生，`npm test` 用一般的 node 測不出來。

缺點：舊版還開著時打開新版，兩邊會用到同一個資料夾，解壓可能失敗；原本同一版的 exe 連點兩次也有一樣的風險。

### 發版（release-please）

版本號、CHANGELOG、tag 和 GitHub Release 交給 [release-please](https://github.com/googleapis/release-please)（`.github/workflows/release-please.yml`），**不要自己改 `package.json` 的版本號、自己打 tag**。

1. 平常照舊 commit、推到 main。release-please 讀上一版之後的 commit 標題，開一個（之後一直更新同一個）「chore(main): release x.y.z」的 PR，裡面改好 `package.json`、`package-lock.json` 的版本號、`CHANGELOG.md`，和 README 下載那一行的檔名（那一行最後的 `x-release-please-version` 註解是給它找的記號）。
2. 版本號看 commit 標題的前綴：有 `feat:` 升中間那一位（1.6.0 → 1.7.0），只有 `fix:` 升最後一位（→ 1.6.1），`feat!:` 或內文有 `BREAKING CHANGE:` 升第一位；只有 `docs:`、`refactor:`、`test:` 這些不會開發版 PR。要指定版本號就在某個 commit 的內文最後寫一行 `Release-As: 2.0.0`。
3. CHANGELOG 只放 commit 的標題，分類照 `release-please-config.json` 的 `changelog-sections`：新功能（`feat`）、修正（`fix`）、效能（`perf`）、畫面調整（`style`）；`docs`、`refactor`、`test`、`build`、`chore` 不列。所以標題要寫成使用者看得懂的一句話。
4. 要發版時：先在本機 `npm run dist` 打包、打開 exe 測過，再到 GitHub merge 發版 PR。merge 之後 release-please 打 tag、建 Release，接著在 Windows 機器上 `npm test`、`npm run dist`，把 exe 傳到那個 Release。傳好後下載下來打開一次確認。
5. merge 完在本機 `git pull`：發版 PR 是在 GitHub 上 merge 的，本機的 main 少了那個改版本號的 commit，不拉下來下次推會被拒絕。
6. Release 的說明想補充（截圖、這版重點）：發版後到 GitHub 的 Release 頁面直接編輯。發版前改 PR 裡的 CHANGELOG 會在下次推 commit 時被重新產生的內容蓋掉。

第一次用之前要在 GitHub 的專案設定 **Settings → Actions → General → Workflow permissions** 勾「Allow GitHub Actions to create and approve pull requests」，不然它開不了 PR。GitHub 的限制：用 Actions 自己的權限開的 PR 不會觸發自動測試（`test.yml`），所以發版 PR 旁邊不會有 ✓；打包 exe 前會再跑一次 `npm test`，失敗就不會傳 exe。目前的版本記在 `.release-please-manifest.json`，由 release-please 自己改。

`build.extraResources` 除了 `probe.ps1`，還把範例造型包（`examples/skins/example`）放到 exe 的 `resources\example-skin`（asar 外面），造型包視窗的「範例造型包」從那裡裝進來、匯出（skin-packs.js 的 `exampleDir`，開發時直接用專案裡的）。範例造型包的圖是用 Pawformance 自己的畫法畫的（`npm run example-pack`，跟 `npm run icon` 一樣在隱藏視窗裡畫），改了畫法或造型包的格式就重跑一次。

> `build.electronDist` 特意指向 `node_modules/electron/dist`。electron-builder 預設會再去 GitHub 抓一份 115MB 的 Electron，而它的 8 執行緒分段下載器在某些網路環境會整個卡死（而且不會逾時重試）。`npm install` 早就把同版本抓好了，直接用現成的既快又不會卡。

設定存在 `%APPDATA%\Pawformance\settings.json`。改名前的舊設定（`%APPDATA%\Monitor-CPU`，更早是 `%APPDATA%\crab-monitor`）會在第一次啟動時自動複製過來（用複製的，舊版 exe 的設定不會不見），見 `main.js` 的 `LEGACY_NAMES`。

名字：英文 `Pawformance`（paw ＋ performance）用在設定資料夾、開機啟動的登錄檔項目、單一執行個體鎖與 exe 檔名（`APP_NAME`）；畫面上顯示「爪印 Pawformance」（`APP_LABEL`）。

---

## 專案結構

```
src/
  main/
    main.js           Electron 主程序：吉祥物的置頂穿透視窗、滑鼠穿透、套用設定、選單、IPC、開機自動啟動、休閒判斷、啟動流程
    config.js         設定檔：預設值、吉祥物清單（MASCOTS）、讀寫 settings.json、改名前的舊設定搬過來、繪圖方式（啟動前決定）
    tray.js           右下角的小圖示：跟著吉祥物換圖示（螃蟹變色、小鳥搖頭、造型包角色）、提示文字、直接顯示 / 收進 ^
    settings-window.js 設定視窗：打開、標題列跟著明亮／黑暗換色、溫度讀不到的說明
    skin-packs.js     這次載入了哪些造型包、匯入、裝範例造型包、匯出範例、刪除
    dev-tools.js      開發時的 --dev-* 指令（截圖、測試）和設定視窗「測試」分頁的按鈕，打包後不理
    temp-cleanup.js   清掉舊版 portable exe 留在 %TEMP% 的整份程式（見「打包成單一 exe」）
    metrics.js        取樣邏輯（CPU、記憶體用純 JS，其餘交給 probe）
    probe.ps1         常駐的 PowerShell 取樣程序，大約每 2～3 秒吐一行 JSON（溫度、GPU、顯示卡記憶體、網速、電池、最吃 CPU 的程式）
    window-watcher.js 常駐的 PowerShell，列出其他視窗的位置給小鳥找標題列停、螃蟹爬；換算成可以站的上緣和外框
    key-watcher.js    常駐的 PowerShell，數使用者按了幾下鍵盤（不記錄按了哪些鍵），也每秒看一次前景是哪個程式
    tray-icon.js      備用的點陣系統匣圖示（Canvas 版還沒畫好或畫失敗時才用）
    adventure.js      冒險模式在主程序這邊：每 5 秒推進遊戲、存檔、冒險視窗和它的 IPC、請吉祥物冒提示
    skins.js          造型包：檢查 pack.json、匯入（資料夾或 .pawpack）、匯出成 .pawpack、刪除、讀圖
    zip.js            讀寫 zip（.pawpack 的內容），只用 Node 內建的 zlib；解別人給的檔案時擋不安全的路徑、太大、壞掉的
    skin-editor.js    造型包視窗在主程序這邊：管理（裝好的造型包、原本的內容）的 IPC，編輯器讀寫 pack.json 和圖片（只限正在編的那個造型包）、邊改邊檢查（editor:check）
    rpg/
      engine.js       冒險的遊戲邏輯（經驗、遇敵、掉寶、探險挖寶、背包、強化、分解、兌換、轉生、天賦），不碰 Electron
      formulas.js     數值公式（升級經驗、能力值換成數值、敵人的數值、裝備）
      battle.js       一場戰鬥怎麼算
      save.js         存檔（先寫暫存檔再改名，留一份備份）
  preload/
    preload.js          吉祥物視窗的 contextBridge，只開放需要的幾個方法
    settings-preload.js 設定視窗的 contextBridge
    adventure-preload.js 冒險視窗的 contextBridge
    editor-preload.js 造型包視窗的 contextBridge
  renderer/
    index.html
    style.css
    crab.js        螃蟹的 Canvas 畫法（身體、螯、腳、眼柄、熱氣），也負責產生系統匣圖示
    bird.js        小鳥的 Canvas 畫法（走路、展翅、歪頭、啄、理毛、伸展、翻跟斗）、睡覺的圓床、系統匣圖示
    bear.js        台灣黑熊的 Canvas 畫法（走路、衝刺、扒牆、坐著、吃東西）、青剛櫟果實、系統匣圖示
    spoonbill.js   黑面琵鷺的 Canvas 畫法（參數跟 bird.js 一樣，覓食時湯匙嘴左右掃）、系統匣圖示
    turtle.js      綠蠵龜的 Canvas 畫法（爬、游、被抓）、淺水（波浪、反光）、水花泡泡漣漪、系統匣圖示
    pangolin.js    台灣穿山甲的 Canvas 畫法（走路、扒牆、趴著、舔白蟻、捲成球、滾）、白蟻窩、系統匣圖示
    salmon.js      櫻花鉤吻鮭的 Canvas 畫法（游、跳出水面、被抓）、魚卵、系統匣圖示
    dolphin.js     台灣白海豚的 Canvas 畫法（游、跳出水面、被抓）、噴氣孔位置、系統匣圖示
    holiday.js     台灣節日（農曆）的判斷、帽子和黑熊的節日點心
    keyboard.js    打字時變出來的小鍵盤（每種吉祥物共用）、變出來時的那團煙
    paw.js         兩個小腳掌：exe 圖示和設定視窗的工作列圖示
    history-chart.js 設定視窗「監控」分頁的負載歷史小折線圖（最近 5 分鐘、滑鼠移上去看每一秒）
    format.js      網速（Kbps / Mbps）、記憶體大小（GB）、電池的寫法，吉祥物的數值標籤、設定視窗、小圖示的提示共用（主程序 require 這一份）
    app-*.js、app.js  桌面上的吉祥物，index.html 照下面的順序載入、共用同一個最外層（不是模組）：
      app-defs.js  吉祥物清單（MASCOT_DEFS）、造型包的角色、共用常數和目前的狀態
      app-loop.js  尺寸、主迴圈、回報吉祥物附近的範圍
      app-crawl.js 爬行類（螃蟹、黑熊、穿山甲）
      app-fly.js   飛行類（小鳥、黑面琵鷺）
      app-swim.js  游泳類（綠蠵龜、鮭魚、白海豚）、泡泡
      app-draw.js  畫面、數值標籤
      app-eggs.js  彩蛋、黑熊吃鮭魚、動物之間的互動
      app-fun.js   打字時拍鍵盤、睡覺、冒險的桌面提示、跟滑鼠玩
      app.js       滑鼠命中判定、主程序來的資料；事件和主迴圈在這個檔案最後才開始
    settings.html  設定視窗（settings.css、settings.js、theme.js）
    adventure.html 冒險視窗（adventure.css 疊在 settings.css 上、adventure.js）
    editor.html    造型包視窗：管理和編輯器（editor.css 疊在 settings.css 上、editor.js；角色、地圖的表單在 editor-forms.js）
    skin-art.js    造型包的 sprite sheet：切格子、播動畫、畫圖示
    rpg-data.js    冒險的遊戲資料：吉祥物成長、三張地圖 15 層的敵人和收藏品（含小知識）、裝備名稱、材料、天賦
    rpg-art.js     冒險的 Q 版圖：敵人、收藏品、裝備、材料
scripts/
  make-icon.js     用 paw.js 產生 build/icon.ico
  example-pack.js  產生範例造型包（example-pack-page.js 在隱藏視窗裡畫圖，說明.md 從 example-pack-readme.md 複製）
  skin-sample.js   產生替代圖測試包（開發測試用，放在 .tmp）
  skin-test.js     造型包的檢查、匯入、讀圖、zip 和 .pawpack 匯入匯出、引擎測試
  rpg-sim.js       冒險的節奏模擬（幾天升到幾級、打到哪一層、勝率）
  rpg-test.js      冒險引擎的動作檢查
  check-syntax.js  src、scripts 底下每一個 .js 的語法檢查
  probe-test.js    真的跑一次 probe.ps1，檢查輸出的 JSON 格式（只有 Windows）
  temp-cleanup-test.js  清理舊版暫存副本：只刪自己的舊副本，不刪正在跑的、別的程式的
.github/workflows/
  test.yml         GitHub 上的自動測試（推上去、開 pull request 時跑 npm test）
build/
  icon.ico         exe 圖示（16–256px）
  icon.png         256px 預覽
docs/              說明文件與 README 用的圖片（不會被打包進 exe）
examples/skins/example/  範例造型包（npm run example-pack 產生，會打包進 exe 的 resources\example-skin）
```

吉祥物視窗的程式在 2026-12-09 從一個 5000 多行的 app.js 照原本的分段切開，內容和順序都沒變。文件和註解裡寫「app.js 的 某某」指的是這一組檔案。載入時馬上執行的程式只能用到前面檔案的東西；切開時用 TypeScript 的解析器（node_modules 裡有）檢查過每一句，之後要搬動程式也照這個原則。

主程序的 main.js（原本 1900 行）在 2026-12-10 把可以獨立的部分拆成 config.js、tray.js、settings-window.js、skin-packs.js、dev-tools.js，其他視窗的形狀換算併進 window-watcher.js。Node 的模組不共用最外層，拆出去的檔案照 adventure.js、skin-editor.js 的做法匯出 `create…(hooks)`：要用到的設定、視窗、其他功能都由 main.js 用 hooks 傳進去，模組自己的狀態（例如系統匣的圖示快取、設定視窗）關在裡面。改設定的規則（`SETTING_RULES`）和套用（`applySettings`）、吉祥物視窗、滑鼠穿透、IPC 牽涉到的東西太多，留在 main.js。

---

## 新增一隻動物

1. 寫一支畫法（例如 `src/renderer/bear.js`），掛到 `window.MascotArt`，並在 `index.html` 和 `settings.html` 載入（設定視窗的角色縮圖用同一份 `renderIcon`）
2. 在 `src/renderer/app.js` 的 `MASCOT_DEFS` 加一筆：
   - 選用哪一套動作：`crawl` 像螃蟹爬、`fly` 像小鳥飛、`swim` 像綠蠵龜游
   - 爬行類的選項：`climber`（不倒掛、從視窗側邊爬上去）、`food`（偷偷放食物）、`foodReach`（站在食物旁邊吃，食物留在原地）、`run`（負載高時衝刺）、`curl`（被戳到捲成球）
   - 游泳類的選項：`aquatic`（一直待在水裡、不上岸）、`waterDepth`（淺水多深）、`leap`（跳出水面）、`spout`（噴氣孔噴水）
   - `typing` 決定打字時怎麼拍鍵盤（`hands` 用手拍、`stomp` 站上去踩、`front` 放在面前），沒寫的話站上去踩；`front` 的鍵盤放哪一邊由 `typingSide()` 決定，面向的那一邊放不下（會超出螢幕）就放另一邊，打字途中每一格都重新算，吉祥物也跟著轉過去面向鍵盤
   - `sleep` 決定睡姿（`pose` 睡覺的姿勢、`bed` 變出小床），沒寫的話原地閉眼睛睡
3. 在 `src/main/config.js` 與 `src/renderer/settings.js` 的 `MASCOTS` 各加一筆；settings.js 那筆的 `group` 決定牠的縮圖排在設定視窗角色的哪一排（`sky` 空中、`water` 水裡、`land` 地上）

活動範圍的開關、跟滑鼠玩不用另外做，三套動作都已經接好。

---

## 數據是從哪裡來的

這是這個專案唯一比較麻煩的部分，所以分成好幾層，抓得到哪層就用哪層：

| 數據 | 來源 | 相容性 |
| --- | --- | --- |
| **CPU 使用率** | Node 內建的 `os.cpus()` 時間差 | ✅ 所有電腦、所有平台都可以 |
| **GPU 使用率** | ① `nvidia-smi`（有 N 卡就用）<br>② LibreHardwareMonitor 的 WMI<br>③ Windows 內建的 `GPU Engine` 效能計數器 | ✅ Win10/11 幾乎都有第 ③ 層，NVIDIA / AMD / Intel 通吃 |
| **CPU 溫度** | ① LibreHardwareMonitor 的 WMI<br>② ACPI 熱區 `MSAcpi_ThermalZoneTemperature` | ⚠️ 見下方說明 |
| **GPU 溫度** | ① `nvidia-smi`<br>② LibreHardwareMonitor 的 WMI | ✅ N 卡沒問題，其他卡見下方說明 |
| **記憶體** | Node 內建的 `os.totalmem()` / `os.freemem()`（Windows 上 freemem 是「可用」的量） | ✅ 所有電腦都可以，跟工作管理員的「使用中」對得起來 |
| **顯示卡記憶體** | ① `nvidia-smi`（N 卡，每張一行）<br>② 名稱和總量讀登錄檔 `HKLM\SOFTWARE\Microsoft\DirectX` 底下每張顯示卡的資料，用了多少讀 `GPU Adapter Memory` 計數器的專用記憶體，兩邊用 LUID 對起來 | ⚠️ 只有獨立顯卡，好幾張時每張分開；內顯借用主記憶體，整個不顯示 |
| **電池** | Windows 的電源狀態（`SystemInformation.PowerStatus`，也就是 `GetSystemPowerStatus`） | ✅ 筆電都有；桌機沒有電池就整個不顯示 |
| **最吃 CPU 的程式** | `Process` 計數器的 `% Processor Time`（每個程式累計用了多少 CPU 時間），跟上一輪相減 | ✅ 所有電腦都可以，系統服務也算得到 |
| **網速** | `Get-NetAdapterStatistics` 累計收發的位元組數，跟上一輪相減再除以經過的時間 | ✅ Win8 以後都有；顯示在設定視窗的「監控」分頁、小圖示的提示，數值標籤要自己打開；吉祥物不跟著動 |

吉祥物的數值標籤上要放哪些在「監控 → 顯示方式 → 標籤上顯示」選（`labelCpu`、`labelGpu`、`labelMem`、`labelVram`、`labelTemp`、`labelBattery`、`labelDown`、`labelUp`），預設跟以前一樣是 CPU、GPU、溫度，其他要自己打開；溫度、GPU 使用率、顯示卡記憶體、電池讀不到時那一項直接省略。全部關掉的話滑鼠移上去也不會出現標籤。

網速只算實體網卡（`Get-NetAdapter -Physical` 裡連著的有線、Wi-Fi），VirtualBox、Hyper-V、VPN 這類虛擬網卡不算，不然同一份流量會被算兩次。有哪些網卡連著 30 秒查一次就好（約 20 ms），每一輪只讀統計數字。網卡換了或計數器歸零（停用再啟用網卡）那一輪不顯示，下一輪就恢復；沒有連著的網卡就顯示 N/A。顯示的單位是位元（×8）、1000 進位的 Kbps / Mbps，跟電信方案和工作管理員一樣；這是「現在實際在傳多少」，不是方案最快能跑多少（那要連到外面測速，app 不連網所以不做）。只問 Windows 網卡的統計數字，不會自己連到任何地方。

顯示卡記憶體：**每張獨立顯卡分開**（2026-12-10 改的，原本總量和用量各自取最大的那張，好幾張顯示卡時可能是不同張的數字湊在一起）。`GPU Adapter Memory` 計數器每張顯示卡一筆，名稱是 `luid_0x高位_0x低位_phys_0`，只有 LUID 沒有名字；Windows 在登錄檔 `HKLM\SOFTWARE\Microsoft\DirectX\{…}` 替每張顯示卡記了 `Description`、`DedicatedVideoMemory`、`AdapterLuid`、`VendorId`，probe.ps1 的 `Get-VramAdapters` 把兩邊用 LUID 對起來。沒有用 DXGI（要 `Add-Type` 臨時編譯 C#，防毒軟體常把 PowerShell 編譯程式碼當成可疑行為，可攜版在別台電腦可能被擋）。換掉的舊顯卡也留在登錄檔，但 LUID 不會出現在計數器裡；同一個 LUID 有好幾筆時用 `LastSeen` 最新的。外接顯示卡之類後來才出現的 LUID，最多一分鐘重新讀一次登錄檔。`Get-Counter` 每次都要等 1 秒，所以改用 .NET 的 `PerformanceCounterCategory('GPU Adapter Memory').ReadCategory()` 直接讀原始值（約 5 ms；.NET 認得英文名稱，不用翻成當地語言）。專用記憶體小於 512 MB 的（內顯，Intel 寫 128 MB）不算；有的內顯驅動也寫一個夠大的大小，但專用記憶體一直用 0，所以每張卡都要讀到過大於 0 才顯示，讀到過之後，閒置斷電變回 0 也照樣顯示 0，混合顯卡的筆電才不會一下出現、一下消失。有 `nvidia-smi` 時 N 卡（`VendorId` 0x10DE）用它的數字，其他廠牌的獨立顯卡還是讀計數器。輸出是 `vram: [{ name, used, total }]`，metrics.js 最多留 3 張（`VRAM_MAX`），設定視窗監控分頁一張一列、底下寫顯示卡名稱（HTML 只寫第一列，settings.js 照著複製），數值標籤和小圖示提示用「、」隔開。計數器不存在（太舊的 Windows）就不再試；一時讀不到（例如剛從睡眠恢復）跟 GPU 使用率一樣，連續 3 次才暫停 30 秒再試。

電池：用 `System.Windows.Forms.SystemInformation.PowerStatus`，不經過 WMI，每次不到 1 ms，所以每一輪都讀，插拔電源馬上反應。`BatteryChargeStatus` 有 128（沒有電池）或是 255（不知道）就當作沒有電池。「接著電源」看的是 `PowerLineStatus`，不寫「充電中」是因為充飽的時候也是接著電源。

最吃 CPU 的程式：一次讀出所有程式的 `Process` 計數器（`ReadCategory()`，約 7 ms），用 `% Processor Time` 的原始值（累計用了多少 CPU 時間，100 奈秒為單位）跟上一輪相減、除以經過的時間和邏輯核心數，跟工作管理員的百分比一樣。不用 `Process.TotalProcessorTime` 一個一個問，是因為一般權限問不到系統服務（防毒、svchost、Windows Update），PowerShell 還會默默給空值，而它們常常正是最吃 CPU 的。同名的加在一起（計數器把同名的叫做 chrome、chrome#1、chrome#2…），用 `ID Process` 分辨是不是同一個程式，取前三名。不到 1% 的顯示一位小數（`Format.percent`）。這個 app 自己的 electron、PowerShell（探測、鍵盤、視窗的那幾支）也會照實出現在裡面。

`Process` 和 `GPU Adapter Memory` 這兩個計數器第一次載入要好幾秒，所以探測程式先送出第一行（CPU、GPU、溫度、網速），之後才載入它們，畫面不會因此晚出現。

設定視窗最上面只放 CPU、GPU 兩條長條，其他數值（記憶體、顯示卡記憶體、網路、電池、最吃 CPU 的程式）和歷史圖都在「監控」分頁（使用者覺得全部擠在最上面太亂）。只有切到監控分頁時才畫圖。監控分頁從上到下：使用率（CPU、GPU 後面接溫度，記憶體、顯示卡記憶體後面接用了幾 GB；顯示卡記憶體只有獨立顯卡有，好幾張時一張一列）、網路（下載 ↓、上傳 ↑，單位跟電信方案一樣是 Mbps）、電池（只有筆電）、最吃 CPU 的三個程式、顯示方式（歷史圖的開關、數值標籤要不要一直顯示和上面放哪些）。每一項底下的小折線圖是最近 5 分鐘，滑鼠移上去看每一秒的數字。

負載歷史圖：main.js 的 `recordHistory` 每秒記一個點（CPU、GPU、記憶體、顯示卡記憶體的 %（每張顯示卡一個 `vram0`、`vram1`…），下載、上傳的位元組數），只留 5 分鐘；設定視窗關著也照記，打開時用 `settings:history` 拿全部，之後每秒收 `settings:history-point`。畫法在 `history-chart.js`：百分比的圖固定 0～100%，網路的高度跟著這 5 分鐘最快的那一秒取到 1、2、5、10 開頭的 Mbps（最少 1 Mbps），左上角寫刻度；兩個點隔超過 4 秒（電腦睡眠、探測程式重開）就斷開；讀不到的（null）也斷開。顏色是 settings.css 的 `--spark-1`（藍，單條線和下載）、`--spark-2`（橘，上傳），明亮和黑暗各一組，用色盲模擬驗過分得開；網速數字前面有同色的短線，看得出哪條是下載、哪條是上傳。設定 `showHistory`（監控 → 顯示方式，預設打開）關掉時監控分頁只剩數字，主程序照記。

小圖示的提示最多 127 個字（Windows 的限制），放不下時從最後一行（最吃 CPU 的程式）開始省略；文字沒變就不重設。

效能計數器的名稱會隨 Windows 語言在地化（中文版叫「GPU 引擎」），所以程式會先去登錄檔 `Perflib` 把英文名字翻成當地名字再查，中文版 Windows 一樣抓得到。讀不到時這一輪顯示 N/A、下一輪繼續讀；連續讀不到 3 次才暫停 30 秒再試，不會徹底放棄。

### 為什麼溫度顯示 N/A？

因為 **Windows 本身沒有提供通用的 CPU/GPU 溫度介面**。筆電通常有 ACPI 熱區可以讀，桌上型電腦的溫度多半只能透過主機板晶片直接讀取，這件事需要核心層驅動。

想看到溫度的話，裝並執行 [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor)（免費開源）就好：

1. 下載後執行 `LibreHardwareMonitor.exe`
2. 到 `Options` → 勾選 **Remote Web Server 下方的 `WMI Provider`**
3. 讓它留在背景（可以縮到系統匣）

爪印會自動偵測到它開的 WMI namespace 並改用它的數據，**不用重開**，下一次取樣（約 2 秒）就會出現溫度。使用率不受影響，就算完全不裝，CPU 與 GPU 的使用率照樣正常運作。

---

## 視窗與滑鼠

吉祥物是一條跨滿整個螢幕寬度、高 360px 的透明視窗（打開「可以在整個畫面活動」時則是蓋滿整台螢幕），貼在螢幕最底部並用 `screen-saver` 層級蓋在工具列上方；平常整片 `setIgnoreMouseEvents(true)` 讓點擊穿透到工具列，只有游標真的壓在吉祥物身上時才短暫接管滑鼠。

**只在吉祥物附近轉送滑鼠移動**（2026-12-03 修的）：穿透時加上 `{ forward: true }` 才收得到滑鼠移動，但 Windows 上轉送中的透明視窗每收到一次移動就把游標設回箭頭，底下程式的按鈕又設回手指，游標會一直箭頭、手指來回閃（停下來才固定），而且透明視窗蓋到哪裡（整個畫面活動時是整台螢幕）就閃到哪裡。所以 app.js 的 `reportHotZone` 每 0.1 秒回報吉祥物附近的範圍（往外多留 `NEAR` 90 px），main.js 的 `startCursorPoll` 讀到游標在範圍內才開轉送（`applyPassThrough`），其他地方完全不轉送；renderer 的「收不到滑鼠事件就請主程序重接鉤子」也只在範圍內才算。

- 前景是系統管理員權限的視窗（例如工作管理員、有些遊戲）時，Windows 不讓一般程式的滑鼠鉤子收到移動，所以主程序另外每 100ms 讀一次游標位置當備案
- Windows 會默默移除太久沒回應的全域滑鼠鉤子（剛從睡眠恢復時很容易發生），所以睡眠恢復、解除鎖定後會重新裝一次鉤子；游標在視窗裡一直動卻收不到滑鼠事件時，也會自動重新接好
- 其他視窗的位置是 `window-watcher.js` 用一個常駐的 PowerShell 呼叫 Windows 內建的 `user32` / `dwmapi` 每 200ms 讀一次，沒有原生 npm 套件；只有在整個畫面模式、而且開了「到其他視窗上」時才會執行（水生動物不會到其他視窗上，選牠們時也不讀）

---

## 繪圖方式（GPU 用量）

吉祥物是一片透明視窗，每畫一格 Windows 都要把整片視窗重新合成到桌面上；打開「可以在整個畫面活動」時這片視窗是整台螢幕那麼大。為了不吃太多 GPU：

- 有在動時每秒畫 30 格，閒著（坐著、停著、只剩眨眼、睡著）時每秒 12 格；畫面沒變的那一格直接跳過，頭上的數值標籤也只在內容或位置變了時才更新
- **省 GPU**：關掉硬體加速、改用 CPU 繪圖，這個程式本身的 GPU 用量變成 0，只剩 Windows 合成畫面的部分，代價是 CPU 多用一點
- **用顯示卡**：CPU 用得最少
- **自動**：邏輯核心 8 個以上用「省 GPU」，少於 8 個（入門款筆電）用「用顯示卡」

改了要重新啟動才生效，設定視窗會出現「重新啟動」按鈕。

在 Intel UHD 770 內建顯示卡、20 個邏輯核心的桌機上量到的（整台電腦多用的量，整個畫面模式）：

| 做法 | GPU | CPU |
| --- | --- | --- |
| 最初的版本（每秒 60 格） | 約 25～30% | 約 2.3% |
| 用顯示卡 | 約 11～15% | 約 1.2% |
| 省 GPU | 約 6～7% | 約 2.3% |

只在工具列上的時候大約是這些數字的一半。

---

## 讀鍵盤、前景程式與閒置時間

三個「小動作」都不需要額外安裝東西。

### 打字時拍鍵盤（`key-watcher.js`）

常駐的 PowerShell 用 Windows 內建的 `GetAsyncKeyState` 每 40ms 讀一次鍵盤（Add-Type 編譯的 C#，迴圈在 C# 裡跑，PowerShell 不用一直直譯），**只回報「新按下去幾下」和「最近 2.5 秒按過幾種不同的鍵」兩個數字**，不記錄按了哪些鍵。

- 按住不放只算一下；滑鼠按鍵不算；Shift / Ctrl / Alt 只算分左右的那幾個，不然按一下會算兩下
- 要連續打 5 秒以上（中間停超過 2 秒就重新算）、按了 25 下以上，而且最近按過 5 種以上不同的鍵才算開始打字；打遊戲多半一直按 WASD 那幾個鍵，不會觸發
- 沒有任何鍵盤滑鼠動作時（`GetLastInputInfo` 沒變）整輪跳過，閒著時幾乎不花 CPU
- 父程序（Electron）不見了會自己結束
- 設定裡關掉「打字時拍鍵盤」或關掉桌面上的吉祥物，就不讀鍵盤；但冒險模式開著的話還是會讀（打字時經驗漲比較快，一樣只數次數），這時候按鍵不會送給吉祥物，不會跑出鍵盤

### 跟滑鼠玩：判斷是不是在休閒

同一個 PowerShell 每秒看一次前景是哪個程式（只看程式名稱，例如 `chrome`），和 Windows 內建的 `SHQueryUserNotificationState`（有沒有全螢幕的 Direct3D 遊戲、簡報模式、螢幕鎖定），變了才通知主程序。讀鍵盤和看前景程式可以分開開關。主程序在下面三個條件都符合時才算休閒：

1. 前景程式在 `src/main/main.js` 的 `LEISURE_APPS` 清單裡：瀏覽器、影片播放器、Spotify、Office / WPS、記事本與文字編輯器、PDF 閱讀器、檔案總管、LINE / Discord 等。**不在清單裡的一律不算**，所以遊戲不會被誤認
2. 不是全螢幕的 Direct3D、簡報模式或螢幕鎖定
3. GPU 負載不超過 60%（`PLAY_GPU_MAX`；讀不到 GPU 就只看前兩條）

游標位置是主程序用 `screen.getCursorScreenPoint()` 讀的（只讀不寫），休閒的時候才送給吉祥物（開發版一直送，測試按鈕才有游標可以追）。renderer 會估游標的移動速度，瞄準撲到的時候游標會在哪；玩的時候 `setHover` 一律不接管滑鼠，整片視窗維持穿透。被打斷（打字、被抓走、切到遊戲）的話 60 秒後再試，睡醒時重新倒數。

### 太久沒動作就去睡覺

閒置時間是主程序每 2 秒用 Electron 內建的 `powerMonitor.getSystemIdleTime()` 讀的，不需要另外的程序；收到按鍵時 renderer 會先把閒置歸零，不用等主程序下一次回報。

---

## 設定視窗

- 分成「吉祥物 / 小動作 / 監控 / 系統」四頁（開發時多一頁「測試」），會記住上次開的是哪一頁；跟數字有關的（即時數值、歷史圖、數值標籤、溫度讀不到的說明）都在監控，系統只放顯示、效能、開機和離開
- 說明文字放在那個項目底下（開關名稱下面的小字，一行說一件事），不在卡片最後放一整段
- 角色縮圖用各自畫法的 `renderIcon` 畫，所以 `settings.html` 也要載入每支畫法；CSP 因此加上 `img-src data:`
- 明亮 / 黑暗 / 跟著 Windows：選擇存在設定視窗的 `localStorage`，`theme.js` 在 `<head>` 裡先套上 `<html data-theme>`，畫面出來前就決定好顏色；顏色都是 `settings.css` 裡 `:root` 的變數
- 標題列用 Electron 的 `titleBarOverlay`：Windows 的標題列藏起來，最上面那條是自己畫的，右上角的縮小、關閉按鈕是 Windows 蓋上來的，顏色由主程序跟著設定視窗的明亮 / 黑暗換（`settings:titlebar`），視窗沒在使用時變淡
- 改之前的版本留在 git 標籤 `settings-v1`

---

## 冒險模式

玩法和數字見 [rpg.md](rpg.md)。這裡只寫程式怎麼分工。

- **遊戲在主程序跑**：`src/main/rpg/engine.js` 是純 JavaScript，不碰 Electron；`adventure.js` 每 5 秒呼叫 `tick(經過幾秒, 在做什麼)`。一次最多算 15 秒，電腦睡眠、休眠、改系統時間都不會多算；程式關著不會成長
- **在做什麼**：螢幕鎖定、5 分鐘沒碰鍵盤滑鼠算「掛著」；全螢幕 Direct3D 或 GPU 超過 60% 而前景不是休閒程式算「玩遊戲」；最近 30 秒按了 25 下、5 種以上不同的鍵算「打字」；其他算「在用電腦」
- **存檔**：`%APPDATA%\Pawformance\rpg.json`，有事情發生後 4 秒存、平常每分鐘存、離開時一定存；先寫 `rpg.json.tmp` 再改名，上一版留成 `rpg.json.bak`，讀不到就讀備份。**開發版（`npm start`）用另一個 `rpg-dev.json`**，測試灌進去的東西不會跑到正式版的存檔
- **遊戲資料**放在 `src/renderer/rpg-data.js`：冒險視窗用 `<script>` 載入（掛在 `window.RpgData`），主程序用 `require`。放在 renderer 資料夾，冒險視窗跟其他腳本一樣用同一層的路徑載入，不用另外確認 CSP 的 `'self'` 管不管得到上一層資料夾
- **冒險視窗**只負責顯示：主程序有變化時送 `rpg:state`（最多每 0.8 秒一次），按鈕叫 `rpg:act`，主程序只接受 `adventure.js` 的 `ACTIONS` 裡的動作。畫面用字串組出來，跟上次一樣就不動 DOM；CSP 不准 HTML 裡寫 `style="…"`，進度條寬度寫在 `data-w`，放進去之後再用 JS 設
- **戰鬥是一次算完的**，結果（每一下的紀錄）送給冒險視窗照著播動畫；視窗沒開就只留紀錄
- **不先爆雷**：主程序 `handle` 先送 `rpg:battle` 再送同一批的掉寶泡泡和新狀態。冒險視窗播新的一場時（`playNew`）把收到的狀態和泡泡壓在 `hold`，畫面停在打之前，最後一擊後 `REVEAL_AFTER`（0.6 秒）由 `reveal` 一次放出來。遇敵和戰鬥由 `runBattle` 照真實時間推進，切到別的分頁、視窗縮小也會在背後繼續打完（縮小時靠每秒的 setInterval 推進），切回來接著播；換角色、自己做別的動作（切分頁自動送的 `markSeen` 不算）或等太久才會直接放出來，結果放出來之前「重播上一場」不理。桌面吉祥物的升級、掉寶、打盹提示在冒險視窗看得到時延後 `battleShowMs` 再冒
- **關掉角色、地圖**（造型包視窗的「原本的地圖和角色」，設計見 [skins.md](skins.md)）：設定存在 `settings.json` 的 `hiddenMascots`、`hiddenRegions`；main.js 的 `hiddenSets()` 算出實際藏起來的（關掉的地圖的角色也算），透過 `adventure.setHidden` 給引擎。引擎的 `visibleMascots()`、`visibleRegions()` 放在 `view().visible`，冒險視窗用 `vMascots()`、`vRegions()` 列清單（材料、背包、圖鑑的總數照樣算全部）。藏起來的不能派探險，探險中的時間停住。桌面上這隻被藏起來就自動換成看得到的第一隻（`applySettings(..., { auto: true })`，不會觸發黑熊吃鮭魚的彩蛋）；至少要留一隻，`visibleMascots()` 把這次載入的造型包角色也算進去，所以有造型包的角色時原本的可以全部關掉；一隻都看不到的話啟動時 `ensureVisibleMascot` 讓螃蟹回來
- **造型包**（設計見 [skins.md](skins.md)）：`src/main/skins.js` 檢查、匯入、刪除、讀圖，裝好的在 `%APPDATA%\Pawformance\skins\<id>\`；main.js 的 `loadSkins` 在冒險模式讀存檔之前把啟用的造型包用 `D.addPack`（rpg-data.js）加進清單，冒險視窗啟動時用 `rpg:packs` 拿同一份資料自己也 addPack 一次。圖由 `rpg:sheet` 讀成 data URL（CSP 只允許 data: 的圖），`src/renderer/skin-art.js` 切格子、播動畫、畫圖示；adventure.js 的 `drawSkinPuppet`、`drawSkinFoe`、`mascotThumb`、`enemyIcon` 等遇到 `pack` 的就改用它。造型包的地圖借 `base` 的天賦、詞條、背景景色。測試：`node scripts/skin-test.js`；替代圖測試包：`node scripts/skin-sample.js`；開發版不用點選就匯入：`electron . --dev-import-skin=.tmp/skins/sample`（資料夾，或 `.tmp` 裡的 `.pawpack`、`.zip`）。桌面上：main.js 啟動時先 `loadSkins` 再開吉祥物視窗，造型包的角色（id 是「造型包:角色」）加進 `allMascots()` 可以選，app.js 的 `skinMascotDef` 把每個角色登記成一隻吉祥物，走路型用 crawl 引擎、飛行型（`move` 是 `fly`）用小鳥的 fly 引擎（動作由 `skinFlyAnim` 照 `bird` 的狀態挑，起飛、降落的時間記在 `bird.takeoffAt`、`bird.landAt`）、游泳型（`move` 是 `swim`）用綠蠵龜的 swim 引擎（動作由 `skinSwimAnim` 照 `turtle.mode` 挑，`aquatic`、`leap` 照 pack.json 和有沒有 leap 的圖設），`drawSkinMascot` 照姿勢（walk、run、held、fall、sleep、type、climb、ceiling、sit）和狀態（頭暈 `egg.dizzy`、累倒 `egg.faintK`、被戳 `lastPokeAt`、撲游標 `play.phase`）挑動作；飛行型、游泳型和有 `climb` 的走路型才能在整個畫面活動（main.js 的 `packCanRoam`，`freeRoam()` 對其他的造型包角色一律是 false），游泳型不會到其他視窗上（`goesOnWindows`），只有 climb 的設成 `climber`（像黑熊），climb 加 hang 的像螃蟹；設定視窗的選單多一排「造型包」，縮圖用 `settings:packs`、`settings:sheet` 拿資料和圖。冒險視窗的夥伴列表點一下送 `rpg:set-mascot`，main.js 的 `setMascot` hook 走 `applySettings({ mascot })`，跟設定視窗選角色同一條路
- **存檔裡認不得的東西**（之後造型包被拿掉的時候）：引擎 `load` 把認不得的角色、地圖的探險進度原封不動留著；屬於認不得的地圖或主人的裝備（包括穿在身上的）收進 `state.stash`，下次讀檔時認得了就放回背包（滿了放「還沒收進背包」）
- **戰鬥畫面**（`adventure.js` 的「戰鬥畫面」一節）有三種狀態：閒逛（`roam`，吉祥物自由移動）→ 遇敵（`enc`，敵人走進來、「！」、撞在一起、白光和黑條）→ 戰鬥（`play`，照紀錄播），打完回閒逛。吉祥物不是用縮圖，而是直接呼叫桌面上同一支畫法（`CrabArt.drawCrab`、`BirdArt.drawBird`、`MascotArt[id].draw`），動作參數照 app.js 的三種 engine 推進：crawl 照步伐推進 `phase`、fly 拍翅膀（`flap`、`spread`、`tilt`、收腳，降落後走路啄地）、swim 擺尾並依上下游動傾斜；每隻的速度、步伐、大小在 `PUPPET` 表；閒逛和遇敵時再乘 `ROAM_K`（0.7）縮小，戰鬥畫面放大成 1.2 倍。敵人的圖都是朝右畫的，站在右邊的時候左右翻過來。敵人都由 `drawFoe` 畫：照 `FOE_MOTION`（圖的畫法 → float、sway、buzz、hop，其他是呼吸）動，被打的 `knock`、被打倒的 `fall`，眨眼是 `Art.draw` 的 `blink`（`rpg-art.js` 的 `face` 畫成閉眼）。左上角的頭像是 canvas，`drawAvatar` 每秒畫 30 格（縮圖姿勢、眨眼、呼吸），範圍用 `avatarBounds` 量一次記起來
- **拿到東西的提示**：掉了東西、夥伴探險回來時主程序送 `rpg:got`，冒險視窗左上角的吉祥物跳一下、冒「拿到什麼」的泡泡；背包的新裝備（`isNew`）和圖鑑新挖到的收藏品（`newTreasures`）加起來是吉祥物右下角的數字，點一下跳到那一頁
- **探險**：每隻的 `exped`（去哪一層、`follow` 是不是跟著前線、還剩幾秒）存在存檔裡，`tick` 每次扣掉經過的秒數，到 0 就 `finishExpedition` 一次算完這一趟挖了幾次（`dig(…, acc)` 把材料加總起來，不一次一次記紀錄）。桌面上那隻不會在探險：`setActive` 換上來時、或讀檔後的第一次 `tick` 會讓牠提早回來。能去哪一層看 `regionFrontier`：同一張地圖的夥伴在前線打得最遠的那一層（`battleFrontier`），和探險自己探到的那一層（存檔的 `explore`，`addExplore` 在最遠那一層挖滿次數就往下一層，只在同一輪裡有用）取比較遠的
- **兌換**：存檔多一個 `points`（收藏點數）。`tradeIn` 把每種收藏品多的（超過 1 個）換成點數，圖鑑只看有沒有所以不受影響；`buyMaterial`、`buyGear`、`buyExp` 花點數。換到的裝備直接 `push` 進背包、不走 `receive`，所以不會被自動分解，背包滿了就不給換。價錢是 `engine.js` 開頭的 `SHOP_*` 常數，`rpg-sim.js` 加 `trade` 參數可以看兌換對節奏的影響
- **成就**：`rpg-data.js` 的 `ACHIEVEMENTS` 每個有 `stat`、`goal`；引擎 `achievementStats()` 算出所有 stat，`checkAchievements()` 在每次 `tick` 的最後、和冒險視窗每個動作之後（`adventure.js` 的 `rpg:act`）檢查，新達成的記進存檔的 `achievements`（id → 時間）、送點數、發 `achieve` 事件。別的地方沒記的累計數字（探險趟數、傳說裝備、最高強化、兌換點數）放在存檔的 `counters`。稱號是設定的 `title`：`auto`、`none` 或達成的成就 id
- **倒數**（休息、下一隻敵人、探險還要多久）：主程序每 5 秒送一次剩幾秒，冒險視窗自己每秒扣
- **桌面提示**：主程序送 `rpg-fx` 給吉祥物視窗，`app.js` 的「冒險模式的桌面提示」畫星星、寶箱、轉生光圈；打輸頭目的打盹用 `sleep.napT`，跟太久沒動作的睡覺同一套。前景是全螢幕遊戲、簡報時主程序不送
- **Q 版圖**：`rpg-art.js` 用 `rpg-data.js` 裡的 `art: { shape, c, v }`（畫法、兩個顏色、變化）畫，60 個敵人各有自己的樣子，75 個收藏品裡只有幾個顏色不同的（石頭、貝殼、鱗片、有橫紋的羽毛）共用樣子；後來分開畫的放在檔案後面「第二版」那一節（羽毛多了好幾種 `v`）。沒拿到的收藏品用 `source-in` 塗成剪影。要一次看全部的圖，可以用 `--dev-jsfile` 跑一段在畫面上畫總表的程式（見下面）

### 調數字

改了 `src/main/rpg/formulas.js` 或 `engine.js` 的常數之後：

```bash
node scripts/rpg-test.js            # 動作都還正常
node scripts/rpg-sim.js crab 40 1   # 每天 8 小時，40 天的節奏
node scripts/rpg-sim.js crab 1000 1 x rebirth   # 長期：Lv.60 卡住 3 天就轉生、自己選層，看普通 3 以後的節奏
```

改了普通 3 以後的數字（`SOFT_SLOPE`、`GEAR_SLOPE`、轉生的好處）要用 `rebirth` 跑天空、大地、水域各一隻，對照 docs/rpg.md「普通 3 以後」的表。

### 測試分頁（開發版才有）

`npm start` 的冒險視窗多一頁 **🧪 測試**：探險的全部馬上回來、閒著的全部去 8 小時、在現在這一層挖一次、一定挖到某個稀有度的收藏品、掉指定稀有度的專屬裝備或飾品、材料 +100、升一級、快轉 10 分鐘或 1 小時、馬上遇敵、讓頭目出現、補滿體力、冒桌面提示、開發版存檔從頭開始。打包後的 exe 沒有這一頁，主程序也不理 `rpg:dev`。

### 不動滑鼠鍵盤就能檢查畫面（開發版才有）

`npm start` 跑著的時候，再跑一次 electron 帶參數，會交給正在跑的那一份處理：

```powershell
node_modules\.bin\electron.cmd . --dev-test=rpg-hour     # 快轉一小時（測試分頁的按鈕都能用，例如 rpg-gear-3-acc、rpg-treasure-2、rpg-reset）
node_modules\.bin\electron.cmd . --dev-test=all          # 呼叫所有生物（造型包的角色也會來），再一次就叫回去
node_modules\.bin\electron.cmd . --dev-shot=map          # 打開冒險視窗（不搶焦點）、切到那一頁，一段一段往下捲截圖：.tmp\shot-map.png、shot-map-2.png……
node_modules\.bin\electron.cmd . --dev-shot=mascot       # 吉祥物視窗截圖（透明的，桌面提示看得到）
```

造型包視窗：`--dev-editor-open=造型包id` 不用點選就在編輯器打開 skins 裡的那個造型包，`--dev-shot=editor-名字` 截造型包視窗（開著不關，可以配 `--dev-js=showView('anims')` 先切頁，頁面有 installed、builtin、start、info、sheets、anims）。

`--dev-jsfile=.tmp/某個.js` 跟 `--dev-js` 一樣，但程式從檔案讀（太長、塞不進命令列的時候用，只讀專案的 `.tmp`）。`--dev-js=…` 可以在截圖前跑一段頁面上的程式，例如 `--dev-js=openModal({kind:'cleanup'})` 或 `--dev-js=api.dev('gear-3-acc')`（看拿到東西的泡泡；經過 cmd 的關係不要用 `=>`）。設定視窗的「測試」分頁也有幾個冒險按鈕。

---

## 開機時自動啟動

勾選後會寫入 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 的 `Pawformance`；改名前的 `Monitor-CPU`、`crab-monitor` 項目每次啟動都會清掉，免得開機時舊版 exe 也跟著跑。以前的版本有兩個問題，導致勾了也不會啟動：

1. portable exe 執行時其實是先解壓到暫存資料夾再跑，以前登錄檔記的是暫存資料夾裡那份，登出後就被清掉了。現在改記你實際點的那個 exe（electron-builder 提供的 `PORTABLE_EXECUTABLE_FILE`）。
2. Electron 寫入時不會幫路徑加引號，路徑有空白（例如使用者名稱「windows user」）時，Windows 會在空白處切斷路徑。現在路徑一律自己加引號。

每次啟動都會重新寫一次，所以把 exe 搬到別的資料夾後，打開一次新位置的 exe 就會更新成新路徑。`npm start` 跑起來的開發版也會寫入（指向 `electron.exe` + 專案資料夾），最後執行的是哪一份，開機就會啟動哪一份。

只允許跑一份：再執行一次 exe 會把吉祥物和小圖示兩個都叫回來，並打開設定視窗，不會多開第二隻。

---

## 右下角的小圖示

系統匣圖示會在吉祥物視窗載入後，用同一份畫法一次畫好快取起來：螃蟹 21 種顏色（每 5% 一種）× 3 種解析度（16 / 24 / 32px），小鳥搖頭的 8 張，其他動物各一張。還沒畫好或畫失敗時退回 `tray-icon.js` 的點陣版本，確保入口一定存在。

小圖示一直都在：「在右下角顯示小圖示」關掉時只是收進 `^` 裡，所以吉祥物和小圖示可以都關掉，一樣找得到設定。

### 為什麼會直接顯示，而不是藏在 `^` 箭頭裡

Windows 11 預設會把新程式的系統匣圖示收進 `^` 箭頭，要自己到「設定 → 個人化 → 工作列 → 其他系統匣圖示」打開。那個開關其實存在登錄檔 `HKCU\Control Panel\NotifyIconSettings` 的 `IsPromoted`。

小圖示第一次出現時，程式會幫**自己的**那一筆打開，效果跟你在 Windows 設定裡手動打開一樣，不會動到其他程式的圖示。每個 exe 位置只會自動打開一次，之後你若在 Windows 設定裡把它收回去，程式會尊重你的選擇，不會再蓋掉。

「哪些 exe 位置已經打開過」記在設定檔的 `promotedTrayPaths`。1.7.0 以前的 portable exe 每個版本解壓到不同的暫存資料夾（見「打包成單一 exe」），每換一版就多一個位置；啟動時會把已經不存在的路徑從清單拿掉，清單不會越來越長。

Windows 10 用的是另一種格式，這個功能不會生效，要自己把圖示拖到工作列上。

---

## 圖示

exe 圖示 `build/icon.ico` 是兩個小腳掌（像設定視窗標題列上的 🐾），從 `src/renderer/paw.js` 的畫法產生；設定視窗的工作列圖示也是同一份畫法（程式啟動時跟系統匣圖示一起畫，不依賴打包進去的檔案）。改了腳掌的樣子之後重新產生：

```bash
npm run icon
```

腳掌是咖啡色加一圈白邊，深色、淺色的工作列上都看得清楚；20px 以下只畫一個腳掌，否則在檔案總管的小圖示裡會糊成一團。
