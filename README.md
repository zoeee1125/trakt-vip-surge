# trakt-vip-surge

Trakt for iOS(iPhone/iPad App `tv.trakt.trakt`,3.15 實測)的 **Surge MITM 模組**。
在資料層改寫 `apiz.trakt.tv` 的 API 回應,打開 VIP 狀態、關閉廣告、拉高用量上限、解鎖 Watch Now 串流來源。

**不動二進位、不重簽、不越獄**,app 升級也不會失效。

```
[Rule]
AND,((PROTOCOL,QUIC),(DOMAIN-SUFFIX,trakt.tv)),REJECT

[Script]
TraktSettings = type=http-response,pattern=^https?://apiz\.trakt\.tv/users/settings,requires-body=true,max-size=-1,script-path=trakt-vip.js
...
```

---

## 原理

Trakt 的客戶端 VIP 狀態只有三個來源,全部都在 API 回應裡:

| 端點 | 關鍵欄位 | 免費帳號的值 |
|---|---|---|
| `GET /users/settings?extended=browsing,sharing` | `user.vip` / `vip_ep` / `vip_og` / `vip_years` / `vip_veteran_*` | `false` / `0` / `null` |
| `GET /users/settings?extended=browsing,sharing` | `account.display_ads` | `true` |
| `GET /users/settings?extended=browsing,sharing` | `limits.*`(絕對額度,不是 `{current,free,vip}`) | `list.count: 8`、`watchlist.item_count: 1000` … |
| `GET /younify/connections` | 10 個串流來源各自的 `vip` | 全部 `false` |
| `POST /vip/apple/v2/verify`、`/vip/apple/sandbox/v2/verify` | 收據驗證,失敗會把 VIP 打回 false | — |

`http-response` script 在 Surge 交付回應給 app 之前改寫 JSON,app 看到的就是 VIP 帳號。

實測 API host 是 **`apiz.trakt.tv`**(`api.trakt.tv` 只是 binary 裡的舊字串,實機沒用到)。

---

## 安裝

### 1. 放腳本(位置很重要)

`.js` 必須放在 **Surge 的 profile 目錄**,和 `Surge.conf` 同一層。
iOS 上是「檔案」App → `我的 iPhone/Surge/`,**不要**放進子目錄。

```
我的 iPhone/Surge/
├── Surge.conf
├── trakt-vip.js
├── aasa.js
└── TraktVIP.sgmodule
```

`script-path` 的相對路徑是相對 **profile 目錄**解析,不是相對模組檔案。放錯地方會靜默失敗。

### 2. 安裝模組

Surge →「模組」→ 右上 `+` →「從檔案安裝」→ 選 `TraktVIP.sgmodule` → 確認開關是**開**的。

### 3. 開啟 MITM

- Surge 主頁 → MITM → 開啟
- 憑證 → 生成並安裝 CA → iOS `設定 → 一般 → VPN 與裝置管理` 安裝描述檔
- iOS `設定 → 一般 → 關於本機 → 憑證信任設定` → 打開 Surge CA
- `hostname` 已由模組用 `%APPEND%` 追加 `apiz.trakt.tv, app.trakt.tv`

伺服器會回 `alt-svc: h3=":443"`,app 可能走 HTTP/3,而 QUIC 不吃 MITM,所以模組帶了一條
`PROTOCOL,QUIC` 的 REJECT rule 把它壓回 TCP。

---

## 改了什麼

`/users/settings` 共 19 個欄位:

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

`/younify/connections`:10 個串流來源的 `vip` 全部 `false` → `true`。

`/vip/apple/*/verify`:`{"success":true,"vip":true}`。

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

`LIMITS` 與 `VETERAN` 兩個物件可直接改目標值。

---

## script 觸發範圍

刻意收窄,避免 iOS NE 記憶體被大 body 撐爆(`/watchnow/sources` 有 950 KB):

```
^https?://apiz\.trakt\.tv/users/settings
^https?://apiz\.trakt\.tv/younify/connections
^https?://apiz\.trakt\.tv/vip/apple/
^https?://apiz\.trakt\.tv/(v3/)?users/me(\?|$|/usage)
^https?://app\.trakt\.tv/\.well-known/apple-app-site-association
```

Surge 每個回應只會跑**第一個**命中的 `http-response` script,模組的 script 會插在列表最前面。

---

## 疑難排解

### 腳本完全沒生效?

先比對 `/users/settings` 的回應是不是 `"vip": false`。若是,代表 script 根本沒被執行。最常見兩個原因:

**1. `max-size=0`**

> If the response body exceeds this limit, Surge falls back to **passthrough mode: the script is skipped** ... A value of `-1` removes the limit.

`max-size=0` 等於「最多只收 0 bytes」,任何有 body 的回應都會被跳過。本模組用 `max-size=-1`。

**2. `script-path` 放錯位置**

相對路徑是相對 **profile 目錄**,不是模組檔案所在目錄。

### 想確認 script 有沒有跑

在 script 行加上 `debug=true`,Surge 會把 `console.log()` 輸出到**請求的「備註」欄**:

```
TraktSettings = type=http-response,pattern=...,requires-body=true,max-size=-1,script-path=trakt-vip.js,debug=true
```

然後在 script 裡加一行 `console.log("[TraktVIP] enter " + url);`。

---

## `aasa.js`(可選)

改寫 `app.trakt.tv/.well-known/apple-app-site-association`,讓側載後的 app 也能通過
`ASWebAuthenticationSession` 的 HTTPS callback 關聯檢查:

> Application with identifier tv.trakt.trakt is not associated with domain app.trakt.tv.
> Using HTTPS callbacks requires Associated Domains using the 'webcredentials' service type.

只有在 app 仍帶 `com.apple.developer.associated-domains` entitlements 時才有意義。
**已經登入過的話不需要這條**,可以從模組裡刪掉對應的 `[Script]` 行。

---

## 限制

**客戶端 gate 全開**:VIP 徽章、廣告關閉、額度顯示、Watch Now 各來源的 VIP 解鎖、upsell 畫面不再擋。

**伺服器強制的改不到**:真的去建第 9 個 list、寫入超過免費額度,Trakt 後端仍會回 403/422。
這類只有真正持有 VIP 的 token 才會消失。

---

## 檔案

| 檔案 | 說明 |
|---|---|
| `TraktVIP.sgmodule` | 模組本體:QUIC 阻擋 + 5 條 script + MITM hostname |
| `trakt-vip.js` | 改寫 `apiz.trakt.tv` 的 JSON 回應 |
| `aasa.js` | 改寫 `app.trakt.tv` 的 AASA(可選) |

## 授權

MIT

---

## 懶人安裝(遠端版)

`TraktVIP.remote.sgmodule` 把 `script-path` 指向 GitHub raw URL,不必手動放 js 檔。
Surge →「模組」→ 右上 `+` →「從 URL 安裝」,貼上:

```
https://raw.githubusercontent.com/zoeee1125/trakt-vip-surge/main/TraktVIP.remote.sgmodule
```

遠端腳本會被下載並自動快取(`script-update-interval` 預設 86400 秒)。
改動 `trakt-vip.js` 後想立刻生效,重新整理模組即可。
