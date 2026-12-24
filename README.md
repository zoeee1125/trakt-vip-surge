# Trakt VIP Unlock for Surge / Loon

![Surge iOS](https://img.shields.io/badge/Surge-iOS%205.x-blue)
![Loon](https://img.shields.io/badge/Loon-3.5.1%2B-blue)
![Trakt iOS](https://img.shields.io/badge/Trakt%20iOS-3.15-red)
![License](https://img.shields.io/badge/license-MIT-green)
![Platform](https://img.shields.io/badge/platform-iOS%20%7C%20iPadOS-lightgrey)

用 Surge 或 Loon 的 MITM `http-response` script,在資料層改寫 Trakt iOS 的 API 回應,打開 VIP 狀態、關閉廣告、拉高用量上限、解鎖 Watch Now 串流來源。兩個平台共用同一份腳本（`trakt-vip.js`、`aasa.js`）。

| | |
|---|---|
| 動二進位 | 否 |
| 重簽 IPA | 否 |
| 越獄 | 否 |
| app 升級後失效 | 否 |

---

## Project Name and Description

**trakt-vip-surge** — Trakt for iOS(`tv.trakt.trakt`)的 Surge 模組。

Trakt 的 VIP 狀態完全由 `apiz.trakt.tv` 的回應決定:`/users/settings` 裡的 `user.vip`、`account.display_ads`、`limits.*`,以及 `/younify/connections` 裡各串流來源的 `vip` 旗標。這個模組在 Surge 把回應交付給 app 之前改寫這些 JSON,app 看到的就是一個 VIP 帳號,因此徽章、廣告、額度、Watch Now 來源、upsell 畫面全部跟著變。

因為只動資料層,不碰簽章,app 從 App Store 更新後模組照樣生效。

---

## Technology Stack

| 層 | 技術 | 版本 / 備註 |
|---|---|---|
| 攔截層 | Surge iOS, `http-response` script + MITM | iOS 5.x;`max-size=-1`、`requires-body=true` |
| 傳輸層 | `PROTOCOL,QUIC` REJECT rule | 伺服器回 `alt-svc: h3=":443"`,QUIC 無法 MITM,需壓回 TCP |
| 腳本語言 | JavaScript(ES5 語法) | 跑在 Surge 的 JSC / WebView 引擎,無 `let` / 箭頭函式 / template literal |
| 設定格式 | Surge Profile DSL / Module | `#!name`、`#!desc`、`%APPEND%`、`[Rule]`、`[Script]`、`[MITM]` |
| 目標 app | Trakt for iOS | `CFBundleIdentifier = tv.trakt.trakt`,3.15(build 1078),`MinimumOSVersion 18.6` |
| 資料來源 | Trakt API | host `apiz.trakt.tv`,`trakt-api-version: 2` |
| 驗證工具 | Node.js `vm` + HAR | 離線回放,不需手機 |

> 實測 host 是 `apiz.trakt.tv`。binary 裡的 `api.trakt.tv` 是舊字串,實機沒用到,所以模組不攔它。

---

## Project Architecture

```
┌──────────────┐   HTTPS    ┌───────────────────────────┐   HTTPS   ┌──────────────┐
│  Trakt app   │ ─────────► │  Surge Network Extension  │ ────────► │ apiz.trakt.tv│
│  (iOS)       │            │                           │           └──────────────┘
│              │            │  1. MITM:解密 TLS         │
│              │            │  2. pattern 比對 URL      │
│              │            │  3. http-response script  │
│              │ ◄───────── │     改寫 JSON body        │
└──────────────┘  改寫後     └───────────────────────────┘
                              QUIC 先被 REJECT,強制走 TCP
```

### 為什麼要擋 QUIC

Trakt 的 response 帶 `alt-svc: h3=":443"`。走 HTTP/3(QUIC)時 Surge 無法解密,script 不會執行。模組第一條規則把它擋掉,讓連線回落 HTTPS/TCP:

```
AND,((PROTOCOL,QUIC),(DOMAIN-SUFFIX,trakt.tv)),REJECT
```

### 改寫面

| 端點 | 角色 | 免費帳號的值 |
|---|---|---|
| `GET /users/settings` | `user.vip` / `vip_ep` / `vip_og` / `vip_years` / `vip_veteran_*` | `false` / `0` / `null` |
| `GET /users/settings` | `account.display_ads` | `true` |
| `GET /users/settings` | `limits.*`(絕對額度,不是 `{current,free,vip}`) | `list.count: 8`、`watchlist.item_count: 1000` … |
| `GET /younify/connections` | 10 個串流來源各自的 `vip` | 全部 `false` |
| `POST /vip/apple/v2/verify`<br>`POST /vip/apple/sandbox/v2/verify` | 收據驗證,失敗會把 VIP 打回 false | `{"success":true,"vip":true}` |

`limits` 這一層容易搞錯:settings 裡的 `limits` 是**免費額度的絕對值**,`{current, free, vip}` 三元組是另一支 `/v3/users/me/usage` 的 `UsageLimit` 型別,兩者都由腳本處理。

---

## Getting Started

### Prerequisites

- Surge iOS 5.x(需支援 `http-response` script 與 module)
- Trakt for iOS 3.15 已登入
- Surge CA 憑證已安裝並在「憑證信任設定」中開啟

### 安裝

Surge →「模組」→ 右上 `+` →「從 URL 安裝」:

```
https://raw.githubusercontent.com/zoeee1125/trakt-vip-surge/main/TraktVIP.sgmodule
```

裝好後確認模組開關是**開**的。腳本 `trakt-vip.js` / `aasa.js` 也由模組直接從 GitHub raw 下載(`script-update-interval` 預設 86400 秒),手機上不需要放任何檔案;之後我改動腳本,你這邊自動跟上,不必重裝模組。

### Loon

1. 在 Loon 啟用 MitM 並信任 Loon 的憑證;插件會把 `apiz.trakt.tv`、`app.trakt.tv` 加入 MitM 主機名稱。
2. Loon → **插件** → 右上 `+` → 貼上網址:

   ```text
   https://raw.githubusercontent.com/zoeee1125/trakt-vip-surge/main/TraktVIP.plugin
   ```

3. 確認插件開關是**開**的。用的是同一份 `trakt-vip.js` / `aasa.js`,改寫邏輯與 Surge 版完全相同。

與 Surge 版的語法差異、每個選擇的依據,以及尚未在真機驗證的事項,見 [docs/loon.md](docs/loon.md)。

### 設定 MITM

1. Surge 主頁 → MITM → 開啟
2. 憑證 → 生成並安裝 CA → iOS `設定 → 一般 → VPN 與裝置管理` 安裝描述檔
3. iOS `設定 → 一般 → 關於本機 → 憑證信任設定` → 打開 Surge CA
4. `hostname` 由模組用 `%APPEND%` 追加 `apiz.trakt.tv, app.trakt.tv`,不需手動填

### 沒生效時先查這兩件事

**一、`max-size` 是不是 0**

> If the response body exceeds this limit, Surge falls back to **passthrough mode: the script is skipped**.

`max-size=0` 等於「最多只收 0 bytes」,任何有 body 的回應都會被跳過。本專案一律用 `max-size=-1`(無限制)。

**二、MITM 的 hostname 有含 `apiz.trakt.tv` 嗎**

模組用 `%APPEND%` 追加,但如果你的 profile 自己有寫死 `hostname =`,Surge 以 profile 那行為準。到 MITM 頁面確認列表裡有 `apiz.trakt.tv` 與 `app.trakt.tv`。

想確認 script 有沒有真的執行,在 script 行加 `debug=true`,Surge 會把 `console.log()` 輸出到請求的「備註」欄。

---

## Project Structure

```
.
├── TraktVIP.sgmodule          # Surge 模組;script-path 指向 raw.githubusercontent.com
├── TraktVIP.plugin            # Loon 插件;與 Surge 模組共用同一份腳本
├── trakt-vip.js               # 主腳本:改寫 apiz.trakt.tv 的 JSON(Surge / Loon 共用)
├── aasa.js                    # app.trakt.tv 的 AASA 改寫(側載登入用,可選;Surge / Loon 共用)
├── docs/
│   └── loon.md                # Loon 版與 Surge 版的差異、依據、尚未驗證事項
├── tools/
│   └── replay.js              # 用 HAR 離線回放腳本
├── README.md
└── LICENSE
```

---

## Key Features

- **VIP 狀態全開**:`user.vip`、`vip_ep`、`vip_og` → `true`,`vip_years` → 10,`vip_veteran_*` 補成 `legend` / tier 10
- **廣告關閉**:`account.display_ads` → `false`
- **用量上限拉高**:9 組 `limits` 全部放大(list 8 → 500、watchlist / collection / notes 的 item_count → 100000 …)
- **Watch Now 來源解鎖**:`/younify/connections` 10 個串流來源的 `vip` 全部 → `true`
- **收據驗證一律成功**:`/vip/apple/*/verify` 直接回 `{"success":true,"vip":true}`,避免驗證失敗把狀態打回 false
- **upsell 畫面不再擋**:VIP 徽章與額度顯示正確後,升級提示自然不出現

### 改寫欄位(`/users/settings`,共 19 個)

| 欄位 | 前 | 後 |
|---|---|---|
| `user.vip` | false | **true** |
| `user.vip_ep` | false | **true** |
| `user.vip_og` | false | **true** |
| `user.vip_years` | 0 | 10 |
| `user.vip_veteran_since` | null | `2015-01-01T00:00:00.000Z` |
| `user.vip_veteran_years` | null | 10 |
| `user.vip_veteran_tier` | null | 10 |
| `user.vip_veteran_title` | null | `legend` |
| `account.display_ads` | true | **false** |
| `limits.list.count` | 8 | 500 |
| `limits.list.item_count` | 1000 | 100000 |
| `limits.watchlist.item_count` | 1000 | 100000 |
| `limits.favorites.item_count` | 100 | 100000 |
| `limits.search.recent_count` | 5 | 100 |
| `limits.collection.item_count` | 1000 | 100000 |
| `limits.notes.item_count` | 100 | 100000 |
| `limits.saved_filters.count` | 5 | 100 |
| `limits.streaming.connection_count` | 1 | 10 |
| `limits.recommendations.item_count` | 100 | 1000 |

### 開關

`trakt-vip.js` 頂端:

```js
var CFG = {
  VIP: true,            // vip / vip_ep / vip_og → true
  VETERAN: true,        // vip_veteran_* 補值(legend 徽章)
  RAISE_LIMITS: true,   // limits 拉高
  HIDE_ADS: true,       // display_ads → false
  UNLOCK_SOURCES: true  // younify 串流來源 vip → true
};
```

目標值在 `LIMITS` 與 `VETERAN` 兩個物件裡,直接改數字即可。

### 邊界

**客戶端 gate 全開**:VIP 徽章、廣告、額度顯示、Watch Now 各來源、upsell 畫面。

**伺服器強制的改不到**:真的建第 9 個 list、寫入超過免費額度,Trakt 後端仍會回 403/422。這一層只有真正持有 VIP token 才會消失。

---

## Development Workflow

1. **改邏輯** → 編輯 `trakt-vip.js`(只動 `CFG` / `LIMITS` / `VETERAN` 通常就夠)
2. **離線驗證** → `node tools/replay.js capture.har`,看欄位 diff(見下一節)
3. **上機驗證** → 把 script 行暫時加上 `debug=true`,Surge 會從磁碟重載並把 `console.log()` 寫進請求備註
4. **抓 HAR 對照** → Surge → 請求列表 → 匯出 HAR,再跑一次 `replay.js`
5. **收尾** → 移除 `debug=true` 與所有 `console.log()`,提交

`replay.js` 直接從 `TraktVIP.sgmodule` 讀 pattern,所以改完模組不用另外維護測試設定。

### Branching

單人專案,`main` 直接提交。改動較大時開 `feat/<name>`,驗證過再合。

---

## Coding Standards

- **只用 ES5 語法**:`var`、`function`、字串拼接。不用 `let` / `const` / 箭頭函式 / template literal / 解構,Surge 的 JSC 引擎與舊版 WebView 不保證支援。
- **一定要呼叫 `$done()`**:沒改動就 `$done({})` 原樣放行;改了就 `$done({ body: JSON.stringify(obj) })`。
- **`$done({body})` 只在 `requires-body=true` 時有效**,否則 Surge 會斷開連線。
- **解析失敗就放行**:`JSON.parse` 包 try/catch,失敗 `$done({})`,不要讓非 JSON 回應被吃掉。
- **pattern 收窄**:`/watchnow/sources` 有 950 KB,大 body 進腳本會撐爆 iOS NE 記憶體,刻意不抓。Surge 每個回應只跑第一個命中的 script。
- **正式版不含日誌**:`console.log` 只在除錯時加,配合 `debug=true`,提交前清掉。
- **改動最小化**:只動已知欄位,不做通用「把所有 `vip` 都改 true」以外的推測性改寫;`walk()` 的白名單(`vip`、`vip_ep`、`vip_og`、`vipEp`、`vipOg`、`isVIP`、`isVip`、`hasVIP`)不要隨意擴張。

---

## Testing

`tools/replay.js` 把 HAR 裡的真實回應餵給腳本,直接印出被改的欄位。pattern 從模組檔案讀取,所以測的和跑的是同一份設定。

```bash
node tools/replay.js capture.har
node tools/replay.js capture.har --verbose        # 連 console.log 一起印
node tools/replay.js capture.har --module TraktVIP.sgmodule
```

實測輸出:

```
OK    https://apiz.trakt.tv/users/settings?extended=browsing,sharing  -> 19 field(s)  [TraktSettings]
        .user.vip: false -> true
        .user.vip_ep: false -> true
        .user.vip_og: false -> true
        .user.vip_years: 0 -> 10
        .user.vip_veteran_since: null -> "2015-01-01T00:00:00.000Z"
        .user.vip_veteran_years: null -> 10
        .user.vip_veteran_tier: null -> 10
        .user.vip_veteran_title: null -> "legend"
        .account.display_ads: true -> false
        .limits.list.count: 8 -> 500
        ...
OK    https://apiz.trakt.tv/younify/connections  -> 10 field(s)  [TraktYounify]
        [0].vip: false -> true
        ...
        [9].vip: false -> true

summary: entries=31 matched=2 rewritten=2 skipped=0 errors=0
```

它同時模擬 Surge 的 skip 行為(`max-size` 超限 → `SKIP`),所以「腳本沒跑」和「跑了但沒改到」在輸出上分得開:

| 輸出 | 含義 |
|---|---|
| 沒有 `OK` / `SKIP` / `pass` 行 | pattern 沒命中 |
| `SKIP … (body > max-size=N)` | 被 `max-size` 擋掉 |
| `OK … -> 0 field(s)` | 跑到了,但沒有欄位需要改 |
| `ERR …` | 腳本拋錯,看訊息 |

需要 Node.js 18+(只用內建 `fs` / `path` / `vm`,無外部依賴)。

---

## Contributing

- 抓 HAR 後**先刪掉 `Authorization: Bearer …` 與 `trakt-api-key`** 再貼到 issue / PR,裡面是完整帳號憑證。
- 改 pattern 或欄位時,附一份去敏感化的 HAR 片段,並在 PR 描述裡貼 `replay.js` 的輸出。
- 新增端點改寫要有真實回應樣本佐證,不要憑欄位名猜。
- `aasa.js` 只對「側載且仍保有 `com.apple.developer.associated-domains` entitlements」的 app 有意義;已正常登入的裝置不需要,可以從模組刪掉對應的 `[Script]` 行。

---

## License

[MIT](LICENSE) © 2026 zoeee1125