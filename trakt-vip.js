/*
 * Trakt VIP unlocker — Surge http-response script
 * 目標: Trakt iOS 3.15 (tv.trakt.trakt)。實測 API host = apiz.trakt.tv。
 *
 * 依真實 HAR 的回應結構改寫:
 *
 *   GET /users/settings?extended=browsing,sharing
 *     { user:{ username, private, deleted, name, vip, vip_ep, director, ids, joined_at,
 *              location, about, gender, age, images, vip_og, vip_years, vip_cover_image,
 *              vip_veteran_since, vip_veteran_years, vip_veteran_tier, vip_veteran_title,
 *              vip_grace_ends_at, dob, email },
 *       account:{ timezone, date_format, time_24hr, cover_image, token, share_code,
 *                 display_ads },
 *       limits:{ list:{count,item_count}, watchlist:{item_count}, favorites:{item_count},
 *                search:{recent_count}, collection:{item_count}, notes:{item_count},
 *                saved_filters:{count}, streaming:{connection_count},
 *                recommendations:{item_count} },
 *       permissions:{ commenting, liking, following }, ... }
 *
 *   GET /younify/connections
 *     [ { id, name, vip, color, images, connectable, connected, active, profile, last_synced_at } ]
 *     → vip 代表「這個串流來源是否需要 VIP」,非 VIP 帳號全部 false
 *
 * 只改資料層:不動二進位、不動簽章,app 升級也不會失效。
 */

(function () {
  // ======== 可調開關 ========
  var CFG = {
    VIP: true,            // user.vip / vip_ep / vip_og → true
    VETERAN: true,        // vip_veteran_* 補值(顯示 legend 徽章)
    RAISE_LIMITS: true,   // limits 各項上限拉高
    HIDE_ADS: true,       // account.display_ads → false
    UNLOCK_SOURCES: true  // /younify/connections 的 vip 全部 → true
  };

  // limits 目標值(免費額度 → 拉高)
  var LIMITS = {
    list:            { count: 500, item_count: 100000 },
    watchlist:       { item_count: 100000 },
    favorites:       { item_count: 100000 },
    search:          { recent_count: 100 },
    collection:      { item_count: 100000 },
    notes:           { item_count: 100000 },
    saved_filters:   { count: 100 },
    streaming:       { connection_count: 10 },
    recommendations: { item_count: 1000 }
  };

  var VETERAN = {
    vip_veteran_since: "2015-01-01T00:00:00.000Z",
    vip_veteran_years: 10,
    vip_veteran_tier: 10,
    vip_veteran_title: "legend"
  };

  var req  = typeof $request  !== "undefined" ? $request  : {};
  var resp = typeof $response !== "undefined" ? $response : {};
  var url  = req.url || "";

  // ---- 收據驗證端點:直接回成功
  if (/\/vip\/apple\/(sandbox\/)?v2\/verify/i.test(url)) {
    $done({
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ success: true, vip: true })
    });
    return;
  }

  var body = resp.body;
  if (body === undefined || body === null || body === "") { $done({}); return; }

  var obj;
  try { obj = JSON.parse(body); } catch (e) { $done({}); return; }

  var changed = 0;

  // ---- limits 拉高
  function raiseLimits(lim) {
    if (!CFG.RAISE_LIMITS || !lim || typeof lim !== "object") return;
    for (var k in LIMITS) {
      if (!Object.prototype.hasOwnProperty.call(LIMITS, k)) continue;
      if (!lim[k] || typeof lim[k] !== "object") continue;
      var tgt = LIMITS[k];
      for (var f in tgt) {
        if (!Object.prototype.hasOwnProperty.call(tgt, f)) continue;
        var cur = lim[k][f];
        if (typeof cur !== "number" || cur < tgt[f]) {
          lim[k][f] = tgt[f];
          changed++;
        }
      }
    }
  }

  // ---- 通用:布林 vip* / UsageLimit{current,free,vip}
  function fixUsageLimit(o) {
    var hasVip = typeof o.vip === "number";
    if (!hasVip) return;
    if (typeof o.current === "number" && o.current !== 0) { o.current = 0; changed++; }
    if (typeof o.free === "number" && o.free !== o.vip) { o.free = o.vip; changed++; }
  }

  function walk(node, depth) {
    if (!node || typeof node !== "object" || depth > 40) return;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) walk(node[i], depth + 1);
      return;
    }
    fixUsageLimit(node);
    var keys = Object.keys(node);
    for (var j = 0; j < keys.length; j++) {
      var k = keys[j], v = node[k];
      if (typeof v === "boolean") {
        if (CFG.VIP && (k === "vip" || k === "vip_ep" || k === "vip_og" ||
                        k === "vipEp" || k === "vipOg" ||
                        k === "isVIP" || k === "isVip" || k === "hasVIP")) {
          if (v !== true) { node[k] = true; changed++; }
        }
      } else if (typeof v === "number") {
        if (k === "vip_years" && v < 10) { node[k] = 10; changed++; }
      } else if (v && typeof v === "object") {
        walk(v, depth + 1);
      }
    }
  }

  // ---- /users/settings 專項
  function patchSettings(o) {
    if (!o || typeof o !== "object" || Array.isArray(o)) return;
    if (o.user && typeof o.user === "object") {
      if (CFG.VETERAN) {
        for (var k in VETERAN) {
          if (!Object.prototype.hasOwnProperty.call(VETERAN, k)) continue;
          if (o.user[k] !== VETERAN[k]) { o.user[k] = VETERAN[k]; changed++; }
        }
      }
      if (CFG.VIP && o.user.vip_grace_ends_at === undefined) {
        o.user.vip_grace_ends_at = null;
      }
    }
    if (o.account && typeof o.account === "object") {
      if (CFG.HIDE_ADS && o.account.display_ads !== false) {
        o.account.display_ads = false;
        changed++;
      }
    }
    raiseLimits(o.limits);
  }

  // ---- /younify/connections 專項
  function patchConnections(arr) {
    if (!CFG.UNLOCK_SOURCES || !Array.isArray(arr)) return;
    for (var i = 0; i < arr.length; i++) {
      var it = arr[i];
      if (it && typeof it === "object" && typeof it.vip === "boolean" && it.vip !== true) {
        it.vip = true;
        changed++;
      }
    }
  }

  patchSettings(obj);
  patchConnections(obj);
  walk(obj, 0);

  if (changed === 0) { $done({}); return; }
  $done({ body: JSON.stringify(obj) });
})();
