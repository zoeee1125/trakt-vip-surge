#!/usr/bin/env node
/*
 * replay.js — 用真實 HAR 離線回放 Surge http-response script
 *
 * 為什麼要這個:
 *   在手機上改一個字就要重裝模組、開 app、抓 HAR,一輪好幾分鐘。
 *   這個工具把「HAR 裡的真實回應」餵給腳本,直接印出被改動的欄位,
 *   驗證邏輯不用碰手機。
 *
 * 用法:
 *   node tools/replay.js <capture.har> [--module TraktVIP.sgmodule] [--script trakt-vip.js] [--verbose]
 *
 *   不給 --module 就用同目錄的 TraktVIP.sgmodule,pattern 直接從模組裡讀,
 *   確保「測的 pattern」和「跑的 pattern」是同一份,不會各改各的。
 *
 * 抓 HAR:
 *   Surge → 請求列表 → 右上 → 匯出 → HAR
 */

"use strict";

var fs = require("fs");
var path = require("path");
var vm = require("vm");

// ---------- argv ----------
var argv = process.argv.slice(2);
if (argv.length === 0 || argv[0] === "-h" || argv[0] === "--help") {
  console.log("usage: node tools/replay.js <capture.har> [--module FILE] [--script FILE] [--verbose]");
  process.exit(argv.length === 0 ? 1 : 0);
}

var harPath = argv[0];
var opt = { module: null, script: null, verbose: false };
for (var i = 1; i < argv.length; i++) {
  var a = argv[i];
  if (a === "--module") opt.module = argv[++i];
  else if (a === "--script") opt.script = argv[++i];
  else if (a === "--verbose" || a === "-v") opt.verbose = true;
}

var root = path.resolve(__dirname, "..");
var modulePath = opt.module ? path.resolve(opt.module) : path.join(root, "TraktVIP.sgmodule");
var scriptPath = opt.script ? path.resolve(opt.script) : path.join(root, "trakt-vip.js");

// ---------- 從模組解析 [Script] 行 ----------
function parseScriptLines(file) {
  var text = fs.readFileSync(file, "utf8");
  var lines = text.split(/\r?\n/);
  var inScript = false;
  var out = [];
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim();
    if (/^\[.*\]$/.test(line)) { inScript = (line === "[Script]"); continue; }
    if (!inScript || !line || line.charAt(0) === "#") continue;

    var eq = line.indexOf("=");
    if (eq < 0) continue;

    var name = line.slice(0, eq).trim();
    var params = {};
    line.slice(eq + 1).split(",").forEach(function (kv) {
      var p = kv.indexOf("=");
      if (p < 0) { params[kv.trim()] = true; return; }
      params[kv.slice(0, p).trim()] = kv.slice(p + 1).trim();
    });

    if (params.type !== "http-response" || !params.pattern) continue;
    // script-path 可能是遠端 URL,取最後一段檔名對到本地檔
    var local = params["script-path"]
      ? path.join(root, path.basename(params["script-path"]))
      : scriptPath;

    out.push({
      name: name,
      re: new RegExp(params.pattern),
      pattern: params.pattern,
      script: params["script-path"] ? local : scriptPath,
      maxSize: params["max-size"],
      requiresBody: params["requires-body"]
    });
  }
  return out;
}

// ---------- 展平 JSON,逐欄位比對 ----------
function flatten(node, prefix, acc) {
  if (node === null || typeof node !== "object") {
    acc[prefix] = node;
    return acc;
  }
  if (Array.isArray(node)) {
    if (node.length === 0) acc[prefix] = "[]";
    for (var i = 0; i < node.length; i++) flatten(node[i], prefix + "[" + i + "]", acc);
    return acc;
  }
  var keys = Object.keys(node);
  if (keys.length === 0) acc[prefix] = "{}";
  for (var j = 0; j < keys.length; j++) flatten(node[keys[j]], prefix + "." + keys[j], acc);
  return acc;
}

function diffJson(before, after) {
  var A = flatten(before, "", {});
  var B = flatten(after, "", {});
  var keys = Object.keys(A).concat(Object.keys(B).filter(function (k) { return !(k in A); }));
  var changed = [];
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (JSON.stringify(A[k]) !== JSON.stringify(B[k])) {
      changed.push({ key: k, from: A[k], to: B[k] });
    }
  }
  return changed;
}

// ---------- 主流程 ----------
var rules = parseScriptLines(modulePath);
if (rules.length === 0) {
  console.error("no [Script] http-response lines found in " + modulePath);
  process.exit(1);
}

var har = JSON.parse(fs.readFileSync(harPath, "utf8"));
var entries = (har.log && har.log.entries) || [];

var stats = { total: entries.length, matched: 0, rewritten: 0, skipped: 0, errors: 0 };

entries.forEach(function (e) {
  var url = (e.request && e.request.url) || "";

  // 模擬 Surge:每個回應只跑第一個命中的 script
  var rule = null;
  for (var i = 0; i < rules.length; i++) {
    if (rules[i].re.test(url)) { rule = rules[i]; break; }
  }
  if (!rule) return;
  stats.matched++;

  var raw = e.response && e.response.content ? e.response.content.text : undefined;
  if (raw === undefined || raw === null) { stats.skipped++; return; }

  // 重現 max-size 的行為:超限就 passthrough
  var limit = parseInt(rule.maxSize, 10);
  if (!isNaN(limit) && limit !== -1 && Buffer.byteLength(raw, "utf8") > limit) {
    console.log("SKIP  " + url.slice(0, 90) + "  (body > max-size=" + limit + ")");
    stats.skipped++;
    return;
  }

  var result = null;
  var logs = [];
  var sandbox = {
    console: { log: function (m) { logs.push(String(m)); } },
    $request: { url: url, method: e.request.method, headers: {} },
    $response: { status: e.response.status, headers: {}, body: raw },
    $done: function (r) { result = r; }
  };

  try {
    vm.runInNewContext(fs.readFileSync(rule.script, "utf8"), sandbox, { timeout: 15000 });
  } catch (err) {
    console.log("ERR   " + url.slice(0, 90) + "  " + err.message);
    stats.errors++;
    return;
  }

  if (opt.verbose && logs.length) {
    logs.forEach(function (l) { console.log("      log: " + l); });
  }

  // 沒回 body = 原樣放行
  if (!result || typeof result.body !== "string") {
    if (opt.verbose) console.log("pass  " + url.slice(0, 90));
    return;
  }

  var before, after;
  try { before = JSON.parse(raw); } catch (e) { before = null; }
  try { after = JSON.parse(result.body); } catch (e) { after = null; }

  if (before === null || after === null) {
    console.log("BODY  " + url.slice(0, 90) + "  (non-JSON body replaced, " +
                Buffer.byteLength(result.body, "utf8") + " bytes)");
    stats.rewritten++;
    return;
  }

  var changed = diffJson(before, after);
  console.log("OK    " + url.slice(0, 90) + "  -> " + changed.length + " field(s)  [" + rule.name + "]");
  changed.forEach(function (c) {
    console.log("        " + c.key + ": " + JSON.stringify(c.from) + " -> " + JSON.stringify(c.to));
  });
  stats.rewritten++;
});

console.log("");
console.log("summary: entries=" + stats.total +
            " matched=" + stats.matched +
            " rewritten=" + stats.rewritten +
            " skipped=" + stats.skipped +
            " errors=" + stats.errors);
process.exit(stats.errors > 0 ? 2 : 0);