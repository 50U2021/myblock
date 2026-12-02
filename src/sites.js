// サイトごとの広告対策（バックグラウンド側）。ページが開かれた瞬間（webNavigation.onCommitted）に、
// そのサイト向けの AdGuard のルールを入れる。
//   - 広告枠の非表示・スタイル: chrome.scripting.insertCSS（ページの中に <style> を置かないので、サイトから見えにくい）
//   - スクリプト: chrome.userScripts.execute（ページ本体の世界。「ユーザー スクリプトを許可」が必要）
//   - どのサイトにも使う広告枠: ページにある class / id を cosmetic.js が知らせてくるので、そのぶんだけ入れる
// AdGuard の新しい版は1時間ごとに確認する（YouTube と同じ。変わっていなければ304でほぼ0バイト）。
import { genericFor, hashIndex, lookup, parseSites, popupBlocked, prepare, SITE_FILTERS, toCss } from "./adguard-sites.js";
import { compile } from "./adguard-yt.js";

let ix = null;
let loading = null;
let bundleMeta = null;
// 索引（約8MB）は1回だけ読む。同梱の版の情報は小さいファイルから
export function getIndex() {
  if (ix) return Promise.resolve(ix);
  loading ??= (async () => {
    bundleMeta ??= await (await fetch(chrome.runtime.getURL("rules/sites-meta.json"))).json();
    const { siteLatestMeta } = await chrome.storage.local.get("siteLatestMeta");
    // 取り込んだ版が同梱より新しく、中身も違う時だけ使う
    const useLatest = siteLatestMeta && siteLatestMeta.hash !== bundleMeta.hash && siteLatestMeta.fetchedAt > Date.parse(bundleMeta.builtAt);
    const next = useLatest
      ? (await chrome.storage.local.get("siteLatest")).siteLatest
      : await (await fetch(chrome.runtime.getURL("rules/sites.json"))).json();
    ix = prepare(next ?? (await (await fetch(chrome.runtime.getURL("rules/sites.json"))).json()));
    return ix;
  })().finally(() => (loading = null));
  return loading;
}
export async function siteStatus() {
  const cur = await getIndex();
  const { siteFollow = {} } = await chrome.storage.local.get("siteFollow");
  const { popupsClosed } = await chrome.storage.local.get("popupsClosed");
  return { versions: cur.versions, counts: cur.counts, latest: cur.hash !== bundleMeta?.hash, follow: siteFollow, popupsClosed };
}

// 閉じた別タブの広告の数（今日・累計）
async function countPopup() {
  const day = new Date().toLocaleDateString("sv-SE");
  const { popupsClosed: c = { day, today: 0, total: 0 } } = await chrome.storage.local.get("popupsClosed");
  if (c.day !== day) Object.assign(c, { day, today: 0 });
  c.today += 1;
  c.total += 1;
  await chrome.storage.local.set({ popupsClosed: c });
}

// スクリプトは組み立てた結果を覚えておく
const compiled = new Map();
function codeOf(body) {
  if (!compiled.has(body)) compiled.set(body, compile(body)?.code ?? null);
  return compiled.get(body);
}

export function setupSites({ getSettings, siteOf }) {
  getIndex(); // 起動したらすぐ読み始める（最初に開いたページに間に合うように）
  let settingsCache = null;
  chrome.storage.onChanged.addListener((c) => {
    if (c.settings) settingsCache = null;
  });
  const settings = async () => (settingsCache ??= await getSettings());
  const allowed = async (url) => {
    let host;
    try {
      const u = new URL(url);
      if (u.protocol !== "http:" && u.protocol !== "https:") return null;
      host = u.hostname;
    } catch {
      return null;
    }
    const s = await settings();
    if (!s.cosmetic || s.disabledSites.includes(siteOf(host))) return null;
    return host;
  };
  const cssExByFrame = new Map(); // "tab:frame" → 例外の集合（共通の広告枠を選ぶ時に使う）

  chrome.webNavigation.onCommitted.addListener(async (d) => {
    const host = await allowed(d.url);
    if (!host) return;
    const r = lookup(await getIndex(), host);
    if (!r) return;
    const target = { tabId: d.tabId, frameIds: [d.frameId] };
    cssExByFrame.set(`${d.tabId}:${d.frameId}`, { host, cssExSet: r.cssExSet, ghide: r.ghide });
    const css = [toCss([...r.css, ...r.high]), ...r.inject].filter(Boolean).join("\n");
    if (css) chrome.scripting.insertCSS({ target, css, origin: "USER" }).catch(() => {});
    if (r.js.length && chrome.userScripts?.execute) {
      const code = r.js.map(codeOf).filter(Boolean).map((c) => `try{${c}\n}catch(e){}`).join("\n");
      if (code) chrome.userScripts.execute({ target, js: [{ code }], world: "MAIN", injectImmediately: true }).catch(() => {});
    }
  });
  // ---- 別窓・別タブで開く広告（ポップアンダーなど）を閉じる ----
  // ページが開いた新しいタブの行き先が、AdGuard の $popup ルールか、ブロックリストの広告ドメインなら閉じる。
  // 広告は数回転送してから本来の行き先に着くことが多いので、開いてから10秒間の転送も見る
  const popupFrom = new Map(); // 新しいタブ → { sourceHost, origin, at }
  let listStats = null;
  const isListBlock = async (m) => {
    listStats ??= await (await fetch(chrome.runtime.getURL("rules/stats.json"))).json().catch(() => ({}));
    const st = listStats[m.rulesetId];
    if (st?.allowFrom) return m.ruleId < st.allowFrom; // HaGeZi・AdGuard DNS
    const ag = listStats.adguard_dnr?.[m.rulesetId]; // AdGuard の通信のルール
    if (ag) return !(ag._nb ??= new Set(ag.notBlock)).has(m.ruleId);
    return false;
  };
  const judge = async (tabId, url) => {
    const p = popupFrom.get(tabId);
    if (!p) return;
    if (Date.now() - p.at > 10_000) return popupFrom.delete(tabId);
    let host;
    try {
      const u = new URL(url);
      if (u.protocol !== "http:" && u.protocol !== "https:") return;
      host = u.hostname;
    } catch {
      return;
    }
    let block = popupBlocked(await getIndex(), host, p.sourceHost);
    if (!block) {
      try {
        const r = await chrome.declarativeNetRequest.testMatchOutcome({ url, type: "sub_frame", initiator: p.origin, tabId: -1 });
        for (const m of r.matchedRules) if (await isListBlock(m)) block = true;
      } catch {
        /* 調べられない時は閉じない */
      }
    }
    if (block) {
      popupFrom.delete(tabId);
      await chrome.tabs.remove(tabId).catch(() => {});
      await countPopup();
    }
  };
  chrome.webNavigation.onCreatedNavigationTarget.addListener(async (d) => {
    const src = await chrome.tabs.get(d.sourceTabId).catch(() => null);
    const sourceHost = await allowed(src?.url ?? "");
    if (!sourceHost) return;
    popupFrom.set(d.tabId, { sourceHost, origin: new URL(src.url).origin, at: Date.now() });
    if (d.url) judge(d.tabId, d.url);
  });
  chrome.webNavigation.onBeforeNavigate.addListener((d) => {
    if (d.frameId === 0 && popupFrom.has(d.tabId)) judge(d.tabId, d.url);
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    popupFrom.delete(tabId);
    for (const k of cssExByFrame.keys()) if (k.startsWith(`${tabId}:`)) cssExByFrame.delete(k);
  });

  // cosmetic.js から: ページにある class / id
  return async function onTokens(msg, sender) {
    const tabId = sender.tab?.id;
    if (tabId === undefined) return;
    const host = await allowed(sender.url ?? "");
    if (!host) return;
    const f = cssExByFrame.get(`${tabId}:${sender.frameId}`) ?? { host, cssExSet: lookup(await getIndex(), host)?.cssExSet ?? new Set(), ghide: lookup(await getIndex(), host)?.ghide };
    if (f.ghide) return;
    const sels = genericFor(await getIndex(), host, msg.tokens, f.cssExSet);
    if (sels.length) await chrome.scripting.insertCSS({ target: { tabId, frameIds: [sender.frameId] }, css: toCss(sels), origin: "USER" }).catch(() => {});
    return sels.length;
  };
}

// ---- AdGuard の新しい版を見張る ----
let checking = null;
export function checkSites(reason) {
  checking ??= (async () => {
    const { siteFollow = {} } = await chrome.storage.local.get("siteFollow");
    const etags = { ...siteFollow.etags };
    const cache = await caches.open("myblock-filters");
    let changed = false;
    try {
      const texts = [];
      for (const f of SITE_FILTERS) {
        const old = await cache.match(f.url);
        const res = await fetch(f.url, { cache: "no-store", headers: etags[f.id] && old ? { "If-None-Match": etags[f.id] } : {} });
        if (res.status === 304) {
          texts.push({ id: f.id, text: await old.text() });
          continue;
        }
        if (!res.ok) throw new Error(`${f.name}: HTTP ${res.status}`);
        const text = await res.text();
        if (!text.includes("! Version:")) throw new Error(`${f.name}: フィルタの形ではない`);
        await cache.put(f.url, new Response(text));
        etags[f.id] = res.headers.get("etag");
        texts.push({ id: f.id, text });
        changed = true;
      }
      if (changed) {
        const next = parseSites(texts);
        if (next.counts.css < 10000) throw new Error("ルールが少なすぎる（取得の失敗とみなして今の版のまま）");
        next.hash = hashIndex(next);
        next.fetchedAt = Date.now();
        const cur = await getIndex();
        if (next.hash !== cur.hash) {
          await chrome.storage.local.set({ siteLatest: next, siteLatestMeta: { hash: next.hash, fetchedAt: next.fetchedAt, versions: next.versions } });
          ix = null;
          getIndex();
        } else changed = false;
      }
      await chrome.storage.local.set({ siteFollow: { status: "ok", checkedAt: Date.now(), etags, error: null, reason } });
      return { changed };
    } catch (e) {
      await chrome.storage.local.set({ siteFollow: { ...siteFollow, status: "error", checkedAt: Date.now(), error: String(e?.message ?? e), reason } });
      return { changed: false, error: true };
    }
  })().finally(() => (checking = null));
  return checking;
}
