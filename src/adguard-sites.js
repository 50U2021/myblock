// YouTube 以外のサイトの広告対策 = AdGuard のフィルタ（Base filter と日本語フィルタ）の「ページの中のルール」をそのまま使う。
//   - サイトごとの広告枠の非表示（example.com##.ad）・スタイルの書き換え（#$#）
//   - サイトごとのスクリプト（scriptlet と JS。広告ブロッカー検知の無効化など）
//   - どのサイトにも使う広告枠の非表示（##.ad-banner）。ページに実際にある class / id のものだけを入れる（全部入れると重い）
// 広告配信元への通信は、これまで通りブロックリスト（HaGeZi・AdGuard DNS）で止める。
// このファイルは拡張機能（service worker）と、同梱を作るスクリプト（scripts/build-sites.mjs, Node）の両方から読み込む。
export const SITE_FILTERS = [
  { id: 2, name: "AdGuard Base filter", url: "https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/platforms/extension/chromium-mv3/filters/2.txt" },
  { id: 7, name: "AdGuard Japanese filter", url: "https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/platforms/extension/chromium-mv3/filters/7.txt" },
];
// YouTube は専用の仕組み（adguard-yt.js）が受け持つ。Twitch は vaft とぶつからないよう、スクリプトだけ入れない
const SKIP_HOST = /(^|\.)(youtube\.com|youtube-nocookie\.com)$/;
const NO_SCRIPT_HOST = /(^|\.)twitch\.tv$/;

const push = (o, k, v) => (o[k] ??= []).push(v);

function splitDomains(part) {
  const list = part.split(",").map((d) => d.trim()).filter(Boolean);
  return { pos: list.filter((d) => !d.startsWith("~")), neg: list.filter((d) => d.startsWith("~")).map((d) => d.slice(1)) };
}

// 「どのサイトにも使う」セレクタを、ページの中で目印になる class / id ごとに分ける
function tokenOf(sel) {
  if (/:(has|not|is|where)\(/.test(sel.split(/[\s>+~]/)[0])) return null;
  const m = sel.match(/^[a-z0-9*-]*(?:\[[^\]]*\])*([.#])([A-Za-z_][\w-]*)/i) ?? sel.match(/(?:^|[\s>+~])[a-z0-9*-]*([.#])([A-Za-z_][\w-]*)\s*$/i);
  return m ? m[1] + m[2] : null;
}

// AdGuard の #$# は「セレクタ { スタイル }」。remove: true などの拡張の書き方は使わない
const cssInjectOk = (body) => /^[^{}]+\{[^{}]+\}$/.test(body) && !/remove\s*:\s*true|:has-text|:contains|:matches-css|:-abp-|:xpath|:upward|:nth-ancestor/.test(body);
// 普通の CSS で書けないセレクタ（拡張CSS）は使わない
const plainSelector = (s) => !/:has-text|:contains|:matches-css|:-abp-|:xpath|:upward|:nth-ancestor|:remove\(|:matches-attr|:matches-property|:others/.test(s);

export function parseSites(texts) {
  const spec = {}; // ドメイン → [[css...], [#$#...], [js...]]（除外ドメインがあれば [本文, [除外...]]）
  const cssEx = {};
  const jsEx = {};
  const tokens = {};
  const high = [];
  const gCssEx = new Set();
  const gJsEx = new Set();
  const ghide = new Set();
  const ehide = new Set();
  const versions = {};
  const popups = [];
  let skipped = 0;
  const add = (domains, slot, body) => {
    const { pos, neg } = splitDomains(domains);
    const v = neg.length ? [body, neg] : body;
    for (const d of pos) {
      if (SKIP_HOST.test(d.replace(/\.\*$/, ".com"))) continue;
      const e = (spec[d] ??= [[], [], []]);
      e[slot].push(v);
    }
    return pos.length;
  };
  for (const { id, text } of texts) {
    for (const raw of text.split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith("!")) {
        const v = line.match(/^! Version: (.+)$/);
        if (v) versions[id] = v[1];
        continue;
      }
      if (line.startsWith("[$")) continue; // パス限定は使わない
      let m;
      if ((m = line.match(/^@@\|\|([a-z0-9.*-]+)\^?\$([a-z,~-]+)$/))) {
        const mods = m[2].split(",");
        if (mods.includes("generichide")) ghide.add(m[1]);
        if (mods.includes("elemhide")) ehide.add(m[1]);
        continue;
      }
      if ((m = line.match(/^([^#]*)#@#(.+)$/))) {
        if (!m[1]) gCssEx.add(m[2]);
        else for (const d of splitDomains(m[1]).pos) push(cssEx, d, m[2]);
        continue;
      }
      if ((m = line.match(/^([^#]*)#@%#(.+)$/))) {
        if (!m[1]) gJsEx.add(m[2]);
        else for (const d of splitDomains(m[1]).pos) push(jsEx, d, m[2]);
        continue;
      }
      if ((m = line.match(/^([^#]*)#%#(.+)$/))) {
        if (m[1] && add(m[1], 2, m[2])) continue;
        skipped++; // ドメインの指定がないスクリプトは使わない
        continue;
      }
      if ((m = line.match(/^([^#]*)#\$#(.+)$/))) {
        if (m[1] && cssInjectOk(m[2]) && add(m[1], 1, m[2])) continue;
        skipped++;
        continue;
      }
      if ((m = line.match(/^([^#]*)##(.+)$/))) {
        const sel = m[2];
        if (!plainSelector(sel)) {
          skipped++;
          continue;
        }
        if (m[1] && splitDomains(m[1]).pos.length) {
          add(m[1], 0, sel);
          continue;
        }
        // どのサイトにも使うもの（~ で除外があればそれも持つ）
        const neg = m[1] ? splitDomains(m[1]).neg : [];
        const v = neg.length ? [sel, neg] : sel;
        const t = tokenOf(sel);
        if (t) push(tokens, t, v);
        else high.push(v);
        continue;
      }
      // 別窓・別タブで開く広告（$popup）: 開いた先のドメインと、開いた元のサイトの条件
      if ((m = line.match(/^\|\|([a-z0-9.-]+)\^?\$([^#]*)$/)) && /(^|,)popup(,|$)/.test(m[2])) {
        const mods = m[2].split(",");
        if (mods.some((x) => x === "badfilter")) continue;
        const dm = mods.find((x) => x.startsWith("domain="));
        const from = dm ? dm.slice(7).split("|").filter((d) => !d.startsWith("~")) : null;
        popups.push(from?.length ? [m[1], from] : m[1]);
        continue;
      }
      if (line.includes("#?#") || line.includes("#$?#")) skipped++;
    }
  }
  // 全体の例外（#@#セレクタ）を先に引いておく
  const dropG = (v) => !gCssEx.has(Array.isArray(v) ? v[0] : v);
  for (const k of Object.keys(tokens)) {
    tokens[k] = tokens[k].filter(dropG);
    if (!tokens[k].length) delete tokens[k];
  }
  const highF = high.filter(dropG);
  return {
    versions,
    spec,
    cssEx,
    jsEx,
    tokens,
    high: highF,
    gCssEx: [...gCssEx],
    gJsEx: [...gJsEx],
    ghide: [...ghide],
    ehide: [...ehide],
    popups,
    counts: {
      domains: Object.keys(spec).length,
      css: Object.values(spec).reduce((a, e) => a + e[0].length + e[1].length, 0),
      js: Object.values(spec).reduce((a, e) => a + e[2].length, 0),
      generic: Object.values(tokens).reduce((a, l) => a + l.length, 0) + highF.length,
      popups: popups.length,
      skipped,
    },
  };
}

export function hashIndex(ix) {
  const s = JSON.stringify([ix.spec, ix.cssEx, ix.jsEx, ix.tokens, ix.high, ix.gCssEx, ix.gJsEx, ix.ghide, ix.ehide, ix.popups]);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

// ---------- 引く ----------
// www.news.example.co.jp → www.news.example.co.jp, news.example.co.jp, example.co.jp, co.jp と、example.* などのワイルドカード
export function keysFor(host) {
  const parts = host.split(".");
  const keys = [];
  for (let i = 0; i < parts.length - 1; i++) {
    const s = parts.slice(i).join(".");
    keys.push(s, `${parts[i]}.*`);
  }
  return keys;
}
const inHost = (host, d) => host === d || host.endsWith(`.${d}`) || (d.endsWith(".*") && keysFor(host).includes(d));
const excluded = (host, neg) => neg?.some((d) => inHost(host, d));
const bodyOf = (v) => (Array.isArray(v) ? v[0] : v);
const negOf = (v) => (Array.isArray(v) ? v[1] : null);

// 読み込んだ索引に、引くための集合を付ける（1回だけ）
export function prepare(ix) {
  ix._gCssEx ??= new Set(ix.gCssEx);
  ix._ghide ??= new Set(ix.ghide);
  ix._ehide ??= new Set(ix.ehide);
  return ix;
}

export function lookup(ix, host) {
  if (SKIP_HOST.test(host)) return null;
  prepare(ix);
  const keys = keysFor(host);
  const has = (set) => keys.some((k) => set.has(k));
  const ehide = has(ix._ehide);
  const ghide = ehide || has(ix._ghide);
  const cssExSet = new Set(keys.flatMap((k) => ix.cssEx[k] ?? []));
  const jsExSet = new Set([...ix.gJsEx, ...keys.flatMap((k) => ix.jsEx[k] ?? [])]);
  const css = [];
  const inject = [];
  const js = [];
  for (const k of keys) {
    const e = ix.spec[k];
    if (!e) continue;
    if (!ehide) {
      for (const v of e[0]) if (!excluded(host, negOf(v)) && !cssExSet.has(bodyOf(v)) && !ix._gCssEx.has(bodyOf(v))) css.push(bodyOf(v));
      for (const v of e[1]) if (!excluded(host, negOf(v))) inject.push(bodyOf(v));
    }
    if (!NO_SCRIPT_HOST.test(host)) for (const v of e[2]) if (!excluded(host, negOf(v)) && !jsExSet.has(bodyOf(v))) js.push(bodyOf(v));
  }
  const high = ghide ? [] : ix.high.filter((v) => !excluded(host, negOf(v)) && !cssExSet.has(bodyOf(v))).map(bodyOf);
  return { css: [...new Set(css)], inject: [...new Set(inject)], js: [...new Set(js)], high, ghide, cssExSet };
}

// ページにある class / id から、どのサイトにも使うセレクタを選ぶ
export function genericFor(ix, host, toks, cssExSet) {
  const out = [];
  for (const t of toks) for (const v of ix.tokens[t] ?? []) if (!excluded(host, negOf(v)) && !cssExSet?.has(bodyOf(v))) out.push(bodyOf(v));
  return out;
}

// CSS にまとめる。1つの書き間違いで他まで無効にならないよう、1つずつ別のルールにする
export function toCss(selectors, chunk = 1) {
  const out = [];
  for (let i = 0; i < selectors.length; i += chunk) out.push(`${selectors.slice(i, i + chunk).join(",\n")}{display:none!important}`);
  return out.join("\n");
}

// 別窓・別タブで開いた先が、AdGuard の $popup ルールに当たるか
export function popupBlocked(ix, targetHost, sourceHost) {
  if (!ix._popups) {
    ix._popups = new Map();
    for (const v of ix.popups ?? []) {
      const [h, from] = Array.isArray(v) ? v : [v, null];
      if (!ix._popups.has(h)) ix._popups.set(h, []);
      ix._popups.get(h).push(from);
    }
  }
  const parts = targetHost.split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    const conds = ix._popups.get(parts.slice(i).join("."));
    if (conds?.some((from) => !from || from.some((d) => inHost(sourceHost, d)))) return true;
  }
  return false;
}
