// YouTube 対策 = AdGuard Base filter の YouTube 向けルールを、そのまま使う。
// MyBlock が見張るのは「AdGuard の新しい版が出たか」だけ。YouTube 側の変化は AdGuard のチームが追いかけている。
//   - 同梱: 作った日の AdGuard のルール（src/yt-adguard.js）。「ユーザー スクリプトを許可」がOFFでも動く
//   - 最新: 1時間ごとに AdGuard の公開フィルタを確認する（変わっていなければ通信はほぼ0バイト）。
//           YouTube 向けの中身が同梱と違えば取り込む。取り込んだ分の実行には「ユーザー スクリプトを許可」が必要
// このファイルは拡張機能（service worker）と、同梱を作るスクリプト（scripts/build-yt-bundle.mjs, Node）の両方から読み込む。
import { scriptlets } from "./vendor/scriptlets.js";

// AdGuard の Chrome（MV3）版拡張機能が使うのと同じ、Chrome 向けにまとめ済みのフィルタ
export const FILTER_URL = "https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/platforms/extension/chromium-mv3/filters/2.txt";
export const CHECK_MIN = 60;
export const NET_RULE_BASE = 300000;
const YT_HOSTS = ["youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"];
// ドメインの指定がない通信のルールのうち、YouTube のサーバー宛てのものだけを使う
const YT_URL = /^\|\|(?:[a-z0-9-]+\.)*(?:youtube\.com|youtube-nocookie\.com|googlevideo\.com|ytimg\.com)[\^/]/;
const MIN_SCRIPTLETS = 5; // これより少なければ「取得がおかしい」とみなして今の版を使い続ける

// ---------- フィルタから YouTube の分を取り出す ----------
function domainsApply(domainPart) {
  if (!domainPart) return null; // 全サイト向けのルールは使わない
  const list = domainPart.split(",").map((d) => d.trim()).filter(Boolean);
  const include = list.filter((d) => !d.startsWith("~"));
  const exclude = list.filter((d) => d.startsWith("~")).map((d) => d.slice(1));
  const hosts = YT_HOSTS.filter((h) => include.includes(h) && !exclude.includes(h));
  return hosts.length ? hosts : null;
}

// 'a', "b\"c", 'd' → ["a", "b\"c", "d"]
export function parseScriptletArgs(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /[\s,]/.test(s[i])) i++;
    if (i >= s.length) break;
    const q = s[i];
    if (q !== "'" && q !== '"') return null;
    i++;
    let v = "";
    while (i < s.length && s[i] !== q) {
      if (s[i] === "\\" && i + 1 < s.length && (s[i + 1] === q || s[i + 1] === "\\")) {
        v += s[i + 1];
        i += 2;
      } else v += s[i++];
    }
    if (s[i] !== q) return null;
    i++;
    out.push(v);
  }
  return out;
}

const RESOURCE = {
  script: "script", xmlhttprequest: "xmlhttprequest", image: "image", stylesheet: "stylesheet", media: "media",
  subdocument: "sub_frame", font: "font", ping: "ping", websocket: "websocket", other: "other", object: "object",
};

// AdGuard の通信のルールを Chrome のルールに直す。Chrome で同じ意味にできないもの（$redirect・$replace など）は使わない
export function toDnr(line, id) {
  let allow = false;
  if (line.startsWith("@@")) {
    allow = true;
    line = line.slice(2);
  }
  const dollar = line.lastIndexOf("$");
  const pattern = dollar >= 0 ? line.slice(0, dollar) : line;
  const mods = dollar >= 0 ? line.slice(dollar + 1).split(",") : [];
  if (!pattern || pattern.startsWith("/") || /\s/.test(pattern)) return null;
  const condition = { urlFilter: pattern };
  const types = [];
  let important = false;
  let hasDomain = false;
  for (const m of mods) {
    const [k, v] = m.split("=");
    if (k === "domain") {
      hasDomain = true;
      const list = (v ?? "").split("|");
      const hosts = list.filter((d) => YT_HOSTS.includes(d));
      if (!hosts.length) return null; // YouTube 以外のサイト向け
      condition.initiatorDomains = hosts;
      const ex = list.filter((d) => d.startsWith("~")).map((d) => d.slice(1));
      if (ex.length) condition.excludedInitiatorDomains = ex;
    } else if (RESOURCE[k]) types.push(RESOURCE[k]);
    else if (k === "third-party") condition.domainType = "thirdParty";
    else if (k === "~third-party") condition.domainType = "firstParty";
    else if (k === "important") important = true;
    else if (k === "match-case") condition.isUrlFilterCaseSensitive = true;
    else return null;
  }
  if (!hasDomain && !YT_URL.test(pattern)) return null;
  if (types.length) condition.resourceTypes = types;
  // AdGuard と同じ強さの順: 例外(@@) は通常のブロックに勝ち、$important はそれにも勝つ
  return { id, priority: (allow ? 40 : 30) + (important ? 20 : 0), action: { type: allow ? "allow" : "block" }, condition };
}

export function extractYouTubeRules(text) {
  const scripts = new Map(); // ルール本文 → 対象ホスト
  const css = new Map();
  const exceptions = new Set();
  const cssExceptions = new Set();
  const netLines = [];
  const badfilters = new Set();
  let version = "";
  let timeUpdated = "";
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("!")) {
      const v = line.match(/^! Version: (.+)$/);
      if (v) version = v[1];
      const t = line.match(/^! TimeUpdated: (.+)$/);
      if (t) timeUpdated = t[1];
      continue;
    }
    if (line.startsWith("[$")) continue; // パス限定のルール（/tv など）は使わない
    let m = line.match(/^([^#]*)#@%#(.+)$/);
    if (m) {
      if (domainsApply(m[1]) || !m[1]) exceptions.add(m[2]);
      continue;
    }
    m = line.match(/^([^#]*)#%#(.+)$/);
    if (m) {
      const hosts = domainsApply(m[1]);
      if (hosts) scripts.set(m[2], hosts);
      continue;
    }
    m = line.match(/^([^#]*)#@#(.+)$/);
    if (m) {
      if (domainsApply(m[1]) || !m[1]) cssExceptions.add(m[2]);
      continue;
    }
    m = line.match(/^([^#]*)##(.+)$/);
    if (m) {
      const hosts = domainsApply(m[1]);
      if (hosts) css.set(m[2], hosts);
      continue;
    }
    if (line.includes("#")) continue; // #?#（拡張CSS）・#$#（スタイルの書き換え）は、今の YouTube 向けには無い
    if (/(?:^|[$,])badfilter(?:,|$)/.test(line)) {
      badfilters.add(line.replace(/,badfilter(?=,|$)|badfilter,?/, "").replace(/\$$/, ""));
      continue;
    }
    if (/domain=[^,]*youtube/.test(line) || YT_URL.test(line.replace(/^@@/, ""))) netLines.push(line);
  }
  for (const e of exceptions) scripts.delete(e);
  for (const e of cssExceptions) css.delete(e);
  const network = [];
  for (const line of netLines) {
    if (badfilters.has(line)) continue;
    const r = toDnr(line, NET_RULE_BASE + network.length);
    if (r) network.push(r);
  }
  return {
    version,
    timeUpdated,
    scripts: [...scripts].map(([body, hosts]) => ({ body, hosts })),
    css: [...css].map(([sel, hosts]) => ({ sel, hosts })),
    network,
  };
}

// ---------- 実行できる形にする ----------
// 1つのルールをコードにする（scriptlet は AdGuard 公式の部品で組み立てる。生の JS はそのまま）
export function compile(body) {
  const m = body.match(/^\/\/scriptlet\((.*)\)$/);
  if (!m) return { code: body, kind: "js" };
  const parts = parseScriptletArgs(m[1]);
  if (!parts?.length) return null;
  const [name, ...args] = parts;
  try {
    const code = scriptlets.invoke({ name, args, engine: "extension", version: "myblock", verbose: false, uniqueId: "myblock" });
    return code ? { code, kind: "scriptlet", name } : null;
  } catch {
    return null;
  }
}

// 対象のホストが同じルールをまとめる。1つのルールが壊れても他は動くよう、ルールごとに try で包む
export function assemble(rules) {
  const compiled = rules.scripts.map((s) => ({ ...s, ...compile(s.body) })).filter((s) => s.code);
  const groups = new Map();
  const push = (hosts, code) => {
    const key = hosts.join(",");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(code);
  };
  for (const s of compiled) push(s.hosts, `try{${s.code}\n}catch(e){}`);
  const byHost = new Map();
  for (const c of rules.css) for (const h of c.hosts) byHost.set(h, [...(byHost.get(h) ?? []), c.sel]);
  for (const [h, sels] of byHost) {
    const cssText = `${sels.join(",\n")}{display:none!important}`;
    push([h], `try{const s=document.createElement("style");s.dataset.myblock="adguard";s.textContent=${JSON.stringify(cssText)};(document.head||document.documentElement).appendChild(s)}catch(e){}`);
  }
  return {
    groups: [...groups].map(([key, codes]) => ({ hosts: key.split(","), code: codes.join("\n") })),
    counts: {
      scriptlets: compiled.filter((s) => s.kind === "scriptlet").length,
      js: compiled.filter((s) => s.kind === "js").length,
      failed: rules.scripts.length - compiled.length,
      css: rules.css.length,
      network: rules.network.length,
    },
  };
}

// YouTube 向けの中身が変わったかどうかを見分ける（AdGuard の版が上がっても、YouTube の分は同じことが多い）
export function hashRules(rules) {
  const s = JSON.stringify([rules.scripts.map((x) => [x.body, x.hosts]), rules.css.map((x) => [x.sel, x.hosts]), rules.network.map((x) => [x.action, x.condition, x.priority])]);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

export function toMatches(hosts) {
  return [...new Set(hosts.flatMap((h) => (h.split(".").length === 2 ? [`*://*.${h}/*`] : [`*://${h}/*`])))];
}

// 取得したフィルタの本文から、保存する形（最新版）を作る。少なすぎる時は null
export function ingest(text) {
  const rules = extractYouTubeRules(text);
  if (!rules.version) return { error: "AdGuard のフィルタの形ではない" };
  const { groups, counts } = assemble(rules);
  if (counts.scriptlets < MIN_SCRIPTLETS) return { error: `YouTube のルールが少なすぎる（${counts.scriptlets}件）ので、取得の失敗とみなして今の版のまま` };
  return { version: rules.version, timeUpdated: rules.timeUpdated, hash: hashRules(rules), groups, network: rules.network, counts };
}
