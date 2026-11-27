/*
 * app.trakt.tv 的 apple-app-site-association 改寫
 *
 * 用途:側載後的 Trakt 只剩 bundle id（或被換成別的 team id)時,
 * ASWebAuthenticationSession 的 HTTPS callback 會因為 appID 不在 AASA 的
 * webcredentials.apps 裡而直接失敗:
 *   "Application with identifier tv.trakt.trakt is not associated with domain app.trakt.tv."
 *
 * 直接把 AASA 換成同時信任官方 team 與側載 appID 的版本。
 * 注意:只有在 app 本身仍帶 com.apple.developer.associated-domains 時才有意義。
 */

(function () {
  var AASA = {
    activitycontinuation: {
      apps: ["GZG6JGPM44.tv.trakt.trakt", "tv.trakt.trakt"]
    },
    applinks: {
      apps: [],
      details: [
        {
          appID: "GZG6JGPM44.tv.trakt.trakt",
          paths: [
            "/callback/app/trakt",
            "NOT /movies/*/?*", "/movies/?*",
            "NOT /shows/*/seasons/*/episodes/*/?*", "/shows/*/seasons/*/episodes/?*",
            "NOT /shows/*/?*", "/shows/?*",
            "NOT /people/*/?*", "/people/?*",
            "NOT /comments/*/?*", "/comments/?*"
          ]
        },
        {
          appID: "tv.trakt.trakt",
          paths: [
            "/callback/app/trakt",
            "NOT /movies/*/?*", "/movies/?*",
            "NOT /shows/*/seasons/*/episodes/*/?*", "/shows/*/seasons/*/episodes/?*",
            "NOT /shows/*/?*", "/shows/?*",
            "NOT /people/*/?*", "/people/?*",
            "NOT /comments/*/?*", "/comments/?*"
          ]
        }
      ]
    },
    webcredentials: {
      apps: ["GZG6JGPM44.tv.trakt.trakt", "tv.trakt.trakt"]
    }
  };

  $done({
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    },
    body: JSON.stringify(AASA)
  });
})();