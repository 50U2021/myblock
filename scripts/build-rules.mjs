#!/usr/bin/env node
// ブロックリスト（MyDNSと同じもの）を、Chromeの declarativeNetRequest のルールに変換する。
//   node scripts/build-rules.mjs                   ネットから最新を取得
//   node scripts/build-rules.mjs --source-dir DIR  DIR/<id>.txt を読む（テスト用）
// 1つのルールに数千ドメインをまとめるので、24万件でも ルール数は百数十個で済む（Chromeの上限に余裕で収まる）。
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const LISTS = [
  { id: "hagezi_pro", file: "hagezi-pro", url: "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/pro.txt" },
  { id: "adguard_dns", file: "adguard-dns", url: "https://adguardteam.github.io/HostlistsRegistry/assets/filter_1.txt" },
];
// main_frame（自分で開いたページそのもの）は止めない。それ以外の読み込みを止める
const RESOURCE_TYPES = ["sub_frame", "stylesheet", "script", "image", "font", "object", "xmlhttprequest", "ping", "csp_report", "media", "websocket", "webtransport", "webbundle", "other"];
const CHUNK = 2000;

const argv = process.argv.slice(2);
const sourceDir = argv.includes("--source-dir") ? argv[argv.indexOf("--source-dir") + 1] : null;
const root = fileURLToPath(new URL("..", import.meta.url));

// MyDNS の shared/listbuild.mjs と同じ読み方（AdGuard形式・hosts形式・ドメインだけの行）
function parseList(text) {
  const block = new Set();
  const allow = new Set();
  const domainRe = /^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/;
  for (let line of text.split(/\r?\n/)) {
    line = line.trim().toLowerCase();
    if (!line || line.startsWith("!") || line.startsWith("#") || line.startsWith("[")) continue;
    let target = block;
    if (line.startsWith("@@")) {
      target = allow;
      line = line.slice(2);
    }
    let domain = null;
    let m = line.match(/^\|\|([^\^\/*|$]+)\^(\$important)?\|?$/);
    if (m) domain = m[1];
    else if ((m = line.match(/^(?:0\.0\.0\.0|127\.0\.0\.1|::|::1)\s+([^\s#]+)/))) domain = m[1];
    else if (domainRe.test(line)) domain = line;
    if (domain) domain = domain.replace(/\.$/, "");
    if (domain && domainRe.test(domain) && domain !== "localhost") target.add(domain);
  }
  return { block, allow };
}

// 親ドメインが既に入っていれば子は不要（requestDomains はサブドメインにも効く）
function minimize(domains) {
  const out = [];
  for (const d of domains) {
    const parts = d.split(".");
    let covered = false;
    for (let i = 1; i < parts.length - 1; i++) if (domains.has(parts.slice(i).join("."))) covered = true;
    if (!covered) out.push(d);
  }
  return out.sort();
}

function toRules(block, allow) {
  const rules = [];
  let id = 1;
  for (let i = 0; i < block.length; i += CHUNK) {
    rules.push({ id: id++, priority: 1, action: { type: "block" }, condition: { requestDomains: block.slice(i, i + CHUNK), resourceTypes: RESOURCE_TYPES } });
  }
  for (let i = 0; i < allow.length; i += CHUNK) {
    rules.push({ id: id++, priority: 2, action: { type: "allow" }, condition: { requestDomains: allow.slice(i, i + CHUNK), resourceTypes: RESOURCE_TYPES } });
  }
  return rules;
}

let stats = {};
try {
  stats = JSON.parse(readFileSync(`${root}rules/stats.json`, "utf8")); // ほかの情報（AdGuard の版など）は残す
} catch {}
for (const list of LISTS) {
  const text = sourceDir
    ? readFileSync(`${sourceDir}/${list.file}.txt`, "utf8")
    : await (await fetch(list.url, { signal: AbortSignal.timeout(60_000) })).text();
  const { block, allow } = parseList(text);
  const b = minimize(block);
  const a = [...allow].sort();
  const rules = toRules(b, a);
  writeFileSync(`${root}rules/${list.id}.json`, JSON.stringify(rules));
  // allowFrom: これ以上のIDは「許可」のルール（別タブの広告を閉じる時の判定に使う）
  stats[list.id] = { domains: b.length, allow: a.length, rules: rules.length, allowFrom: rules.findIndex((r) => r.action.type === "allow") + 1 || rules.length + 1, updatedAt: Date.now() };
  console.log(`${list.id}: ${b.length.toLocaleString()}ドメイン（許可 ${a.length}）→ ${rules.length}ルール`);
}
writeFileSync(`${root}rules/stats.json`, JSON.stringify(stats, null, 2));
