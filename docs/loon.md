# Loon 插件

`TraktVIP.plugin` 與 Surge 模組共用同一份 `trakt-vip.js` / `aasa.js`，五條規則一一對應，判定邏輯不變，只是外殼語法換成 Loon。

引用的 Loon 文件（<https://loon0x00.github.io/docs/>）：`Plugin.md`、`Script_script_v2.md`、`Policy.md`、`Rule_logic_rule.md`、`MitM.md`。

## 與 Surge 版的差異

| 項目 | Surge | Loon | 依據 |
| --- | --- | --- | --- |
| `[Script]` 語法 | `Name = type=http-response,pattern=...,max-size=-1,script-path=...` | `response if ${url} ~= /regex/ then script("url") with tag="Name", timeout=30, requires_body=true` | 新版 Script 語法需要 Loon 3.5.1 (983) 以上（`Script_script_v2.md`），插件以 `#!loon_version = 3.5.1(983)` 宣告 |
| `max-size=-1` | 寫在每條 Script，Surge 的「無限制」寫法 | 省略 | Loon 文件沒有 `max-size` 等於「無限制」的對應語法；5 條 pattern 都不涉及大 body（最大的 `/users/settings` 是 KB 級），用 Loon 預設上限即可 |
| QUIC 阻擋 | `AND,((PROTOCOL,QUIC),(DOMAIN-SUFFIX,trakt.tv)),REJECT` | 改用 `REJECT-NO-DROP` | `Policy.md`：純 `REJECT` 對 QUIC 重複命中可能被自動降級成靜默丟棄（`REJECT-DROP`），`-NO-DROP` 版本維持每次都拒絕、促使連線改走 TCP。協定/邏輯規則最低版本 Loon 3.1.7（`Rule_logic_rule.md`） |
| `[MITM]` → `[Mitm]` | `hostname = %APPEND% apiz.trakt.tv, app.trakt.tv` | `hostname = apiz.trakt.tv, app.trakt.tv` | Loon 插件沒有 `%APPEND%`（Surge 專有）；插件安裝後把這兩個主機名稱併入 Loon 的 MitM 清單（`Plugin.md` 範例） |
| 腳本本身（`trakt-vip.js`、`aasa.js`） | 不動 | 不動 | 兩份腳本只用 `$request`、`$response`、`$done()`、`JSON.parse/stringify`，純 ES5；`http-response` 的 `$done({status, headers, body})` 語意在 Surge 與 Loon 文件裡一致，不需要改寫 |

## 文件沒寫、尚未在真機驗證的事項

1. **插件的 `[Mitm]` 是否自動併入全域清單。** 文件範例沒有明確寫這一點；裝完插件後若 `apiz.trakt.tv` / `app.trakt.tv` 沒被解密，到 Loon 的 MitM 設定頁手動確認/新增。
2. **`REJECT-NO-DROP` 對 `trakt.tv` 這個網域規則的真實命中情形。** 沿用 WeatherKit-CWA 插件已在真機測過的「QUIC + REJECT-NO-DROP」組合，但沒有針對 `trakt.tv` 另外測試；若仍看得到 QUIC 直連、腳本沒跑，比照該專案 `docs/loon.md` 的做法，改成針對 Trakt 所在 ASN 的 `IP-ASN` 規則。
3. **五條 Script 的「同一請求最多一條 Request、一條 Response」規則下，pattern 互不重疊。** 已手動核對 5 個正規表示式彼此不交集（與 `.sgmodule` 逐字相同），但沒有實機跑過。
4. **沒有在真實 Loon + Trakt app 上跑過這份 `.plugin`**（Surge 版已實測，見主 README 的欄位對照表）。安裝後用主 README「沒生效時先查這兩件事」同一套方法驗證：看 `/users/settings` 回應裡的 `user.vip` 是否變 `true`。

## 安裝

```text
https://raw.githubusercontent.com/zoeee1125/trakt-vip-surge/main/TraktVIP.plugin
```

Loon → 插件 → 右上 `+` → 貼上這個網址。裝好後到 Loon 的 MitM 設定確認 `apiz.trakt.tv`、`app.trakt.tv` 在解密清單裡。
