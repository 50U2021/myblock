// MyBlock のバックグラウンド。設定（ON/OFF）に合わせて、ルールと各サイト用スクリプトの登録を切り替える。
import { CHECK_MIN, FILTER_URL, ingest, toMatches } from "./adguard-yt.js";
import { checkSites, setupSites, siteStatus } from "./sites.js";
import { wrapTwitch } from "./twitch-wrap.js";

const DEFAULTS = {
  lists: { hagezi_pro: true, adguard_dns: true, adguard_base: true, adguard_ja: true },
  cosmetic: true,
  youtube: true,
  twitch: true,
  disabledSites: [], // ここに入ったサイトでは何もしない
};
const SITE_RULE_BASE = 100000; // サイトごとのOFF用ルールのID

export async function getSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  return { ...DEFAULTS, ...settings, lists: { ...DEFAULTS.lists, ...settings?.lists } };
}

const excludeFor = (sites) => sites.flatMap((s) => [`*://${s}/*`, `*://*.${s}/*`]);

// ---- YouTube: AdGuard のルール（同梱の版 / 自動で取り込んだ最新の版）----
let bundleCache = null;
async function loadBundle() {
  bundleCache ??= await (await fetch(chrome.runtime.getURL("rules/yt-adguard.json"))).json();
  return bundleCache;
}
async function userScriptsAvailable() {
  try {
    await chrome.userScripts.getScripts();
    return true;
  } catch {
    return false;
  }
}
async function getFollow() {
  const { ytFollow = {} } = await chrome.storage.local.get("ytFollow");
  return { status: "idle", ...ytFollow };
}
async function setFollow(patch) {
  await chrome.storage.local.set({ ytFollow: { ...(await getFollow()), ...patch } });
}

// どちらの版で動かすか。取り込んだ版が同梱より新しく、YouTube 向けの中身も違い、
// 「ユーザー スクリプトを許可」がONの時だけ取り込んだ版を使う。それ以外は同梱の版（ファイルなので許可がなくても動く）
async function pickYouTube() {
  const bundle = await loadBundle();
  const { ytLatest } = await chrome.storage.local.get("ytLatest");
  const newer = ytLatest && ytLatest.hash !== bundle.hash && Date.parse(ytLatest.timeUpdated) > Date.parse(bundle.timeUpdated) ? ytLatest : null;
  const can = await userScriptsAvailable();
  return { bundle, ytLatest, newer, can, mode: newer && can ? "latest" : "bundle" };
}

// 1本でも Chrome に受け付けられないルールがあっても、他は入るように
async function addRulesSafely(rules) {
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({ addRules: rules });
  } catch {
    for (const r of rules) await chrome.declarativeNetRequest.updateDynamicRules({ addRules: [r] }).catch(() => {});
  }
}

async function apply() {
  const s = await getSettings();
  const exclude = excludeFor(s.disabledSites);

  // 1) ブロックリスト（静的ルールセット）のON/OFF
  const ids = Object.keys(s.lists);
  await chrome.declarativeNetRequest.updateEnabledRulesets({
    enableRulesetIds: ids.filter((id) => s.lists[id]),
    disableRulesetIds: ids.filter((id) => !s.lists[id]),
  });

  // 2) サイトごとのOFF（そのサイトを開いている間は、すべての読み込みを許可）
  const old = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: old.map((r) => r.id),
    addRules: s.disabledSites.map((site, i) => ({
      id: SITE_RULE_BASE + i,
      priority: 1000,
      action: { type: "allowAllRequests" },
      condition: { requestDomains: [site], resourceTypes: ["main_frame", "sub_frame"] },
    })),
  });

  // 3) YouTube: AdGuard の通信のルール（ad_status.js だけ通す・広告の通信を止める など）と、ページに入れるルール
  const yt = s.youtube && !s.disabledSites.includes("youtube.com");
  const p = await pickYouTube();
  const active = p.mode === "latest" ? p.newer : p.bundle;
  if (yt) await addRulesSafely(active.network);
  await refreshDynBlockIds();
  const tw = await pickTwitch();
  const twExclude = exclude.length ? { excludeMatches: exclude } : {};
  if (p.can) {
    const existing = await chrome.userScripts.getScripts();
    if (existing.length) await chrome.userScripts.unregister({ ids: existing.map((x) => x.id) });
    if (s.twitch && tw.mode === "latest") {
      await chrome.userScripts.register([{ id: "twitch-latest", matches: ["*://*.twitch.tv/*"], ...twExclude, js: [{ code: wrapTwitch(tw.newer.code, tw.newer.version) }], runAt: "document_start", world: "MAIN" }]);
    }
    if (yt && p.mode === "latest") {
      await chrome.userScripts.register(
        p.newer.groups.map((g, i) => ({
          id: `adguard-${i}`,
          matches: toMatches(g.hosts),
          ...(exclude.length ? { excludeMatches: exclude } : {}),
          js: [{ code: g.code }],
          runAt: "document_start",
          world: "MAIN",
          allFrames: true,
        })),
      );
    }
  }

  // 4) ページに入れるスクリプト（広告枠の非表示・YouTube・Twitch）
  const YT_MATCHES = ["*://*.youtube.com/*", "*://*.youtube-nocookie.com/*"];
  const scripts = [];
  if (s.cosmetic) {
    // YouTube では共通の広告枠の非表示をしない（AdGuard も @@||www.youtube.com^$generichide で外している。隠した枠を YouTube に調べられて検知される）
    scripts.push({ id: "cosmetic", matches: ["<all_urls>"], excludeMatches: YT_MATCHES, js: ["src/cosmetic.js"], runAt: "document_start", allFrames: true });
  }
  if (yt) {
    if (p.mode === "bundle") {
      scripts.push({ id: "yt-adguard", matches: YT_MATCHES, js: ["src/yt-adguard.js"], runAt: "document_start", world: "MAIN", allFrames: true });
    }
    scripts.push({ id: "youtube-page", matches: ["*://*.youtube.com/*"], js: ["src/youtube-page.js"], runAt: "document_start" });
  }
  if (s.twitch) {
    // vaft の「ブラウザではない取り方」の取り次ぎ役（同梱・最新のどちらでも使う）
    scripts.push({ id: "twitch-bridge", matches: ["*://*.twitch.tv/*"], js: ["src/twitch-bridge.js"], runAt: "document_start" });
  }
  if (s.twitch && tw.mode === "bundle") {
    scripts.push({ id: "twitch-vaft", matches: ["*://*.twitch.tv/*"], js: ["src/twitch-vaft.js"], runAt: "document_start", world: "MAIN" });
  }
  for (const sc of scripts) if (exclude.length) sc.excludeMatches = [...(sc.excludeMatches ?? []), ...exclude];
  const registered = await chrome.scripting.getRegisteredContentScripts();
  if (registered.length) await chrome.scripting.unregisterContentScripts({ ids: registered.map((r) => r.id) });
  if (scripts.length) await chrome.scripting.registerContentScripts(scripts);
}

// ---- AdGuard の新しい版を見張る（1時間ごと）----
// 変わっていなければ「304 変わっていません」が返るだけで、本文は送られてこない
let checking = null;
function checkAdGuard(reason) {
  checking ??= (async () => {
    const st = await getFollow();
    const { ytLatest } = await chrome.storage.local.get("ytLatest");
    await setFollow({ status: "checking" });
    try {
      const headers = st.etag && ytLatest ? { "If-None-Match": st.etag } : {};
      const res = await fetch(FILTER_URL, { cache: "no-store", headers });
      if (res.status === 304) {
        await setFollow({ status: "ok", checkedAt: Date.now(), error: null, reason });
        return { changed: false };
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const r = ingest(await res.text());
      if (r.error) throw new Error(r.error);
      const changed = r.hash !== ytLatest?.hash;
      await chrome.storage.local.set({ ytLatest: { ...r, fetchedAt: Date.now(), changedAt: changed ? Date.now() : ytLatest.changedAt } });
      await setFollow({ status: "ok", checkedAt: Date.now(), etag: res.headers.get("etag"), error: null, reason });
      if (changed) await apply();
      return { changed };
    } catch (e) {
      await setFollow({ status: "error", checkedAt: Date.now(), error: String(e?.message ?? e), reason });
      return { changed: false, error: true };
    }
  })().finally(() => (checking = null));
  return checking;
}
// 自動更新: Mac の更新係（updater/）がフォルダを新しい版に差し替えたら、自分で読み込み直す（🔄 と同じ）
async function selfCheck() {
  try {
    const disk = await (await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" })).json();
    if (disk.version && disk.version !== chrome.runtime.getManifest().version) chrome.runtime.reload();
  } catch {
    /* 差し替えの途中など。次の回にまた見る */
  }
}
// ---- Twitch: vaft の改良版（scamorza/TwitchAdBlock）の新しい版を見張る（1時間ごと）----
// 同梱の版（src/twitch-vaft.js）より新しい版が出たら取り込む。実行には「ユーザー スクリプトを許可」が必要
const TW_URL = "https://raw.githubusercontent.com/scamorza/TwitchAdBlock/master/vaft.user.js";
const TW_API = "https://api.github.com/repos/scamorza/TwitchAdBlock/contents/vaft.user.js?ref=master";
const twVersionOf = (code) => code.match(/^\/\/\s*@version\s+(\S+)/m)?.[1] ?? "";
function newerVersion(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}
// 取ってきた中身が本物の vaft の改良版かを確かめる（違うものは取り込まない）
export function validTwitchScript(code) {
  return (
    typeof code === "string" &&
    code.length > 50_000 &&
    code.includes("// ==UserScript==") &&
    /@namespace\s+https:\/\/github\.com\/scamorza\/TwitchAdBlock/.test(code) &&
    /@match\s+\*:\/\/\*\.twitch\.tv\/\*/.test(code) &&
    Boolean(twVersionOf(code))
  );
}
let twBundleVersion = null;
async function twBundled() {
  twBundleVersion ??= twVersionOf(await (await fetch(chrome.runtime.getURL("src/twitch-vaft.js"))).text());
  return twBundleVersion;
}
async function pickTwitch() {
  const bundled = await twBundled();
  const { twLatest } = await chrome.storage.local.get("twLatest");
  const newer = twLatest && newerVersion(twLatest.version, bundled) ? twLatest : null;
  const can = await userScriptsAvailable();
  return { bundled, twLatest, newer, can, mode: newer && can ? "latest" : "bundle" };
}
async function getTwFollow() {
  const { twFollow = {} } = await chrome.storage.local.get("twFollow");
  return { status: "idle", ...twFollow };
}
async function setTwFollow(patch) {
  await chrome.storage.local.set({ twFollow: { ...(await getTwFollow()), ...patch } });
}
let twChecking = null;
function checkTwitch(reason) {
  twChecking ??= (async () => {
    const st = await getTwFollow();
    const { twLatest } = await chrome.storage.local.get("twLatest");
    await setTwFollow({ status: "checking" });
    try {
      // 版の確認は GitHub の API で（raw は最大5分古い）。だめなら raw で
      let res = await fetch(TW_API, { cache: "no-store", headers: { Accept: "application/vnd.github.raw", ...(st.etag && twLatest ? { "If-None-Match": st.etag } : {}) } }).catch(() => null);
      if (!res || (res.status !== 304 && !res.ok)) res = await fetch(TW_URL, { cache: "no-store" });
      if (res.status === 304) {
        await setTwFollow({ status: "ok", checkedAt: Date.now(), error: null, reason });
        return { changed: false };
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const code = await res.text();
      if (!validTwitchScript(code)) throw new Error("vaft の改良版ではない中身だったので取り込まない");
      const version = twVersionOf(code);
      const changed = version !== twLatest?.version;
      await chrome.storage.local.set({ twLatest: { version, code, fetchedAt: Date.now(), changedAt: changed ? Date.now() : twLatest.changedAt } });
      await setTwFollow({ status: "ok", checkedAt: Date.now(), etag: res.headers.get("etag"), error: null, reason });
      if (changed) await apply();
      return { changed };
    } catch (e) {
      await setTwFollow({ status: "error", checkedAt: Date.now(), error: String(e?.message ?? e), reason });
      return { changed: false, error: true };
    }
  })().finally(() => (twChecking = null));
  return twChecking;
}
// ---- vaft の予備の映像を「ブラウザではない取り方」で取る（twitch-wrap.js を参照）----
// Twitch のサーバー宛て以外は取らない。Cookie は送らない。User-Agent は下の DNR のルールで node にする
const TW_HOSTS = /(^|\.)(twitch\.tv|ttvnw\.net)$/;
async function twFetch(req, sender) {
  try {
    if (!/(^|\.)twitch\.tv$/.test(new URL(sender.url ?? "").hostname)) return { error: "not twitch" };
    const u = new URL(req.url);
    if (u.protocol !== "https:" || !TW_HOSTS.test(u.hostname)) return { error: "host not allowed" };
    const headers = { ...req.headers };
    for (const k of Object.keys(headers)) if (/^(user-agent|cookie|origin|referer|host|content-length)$/i.test(k)) delete headers[k];
    const res = await fetch(u.href, { method: req.method || "GET", headers, body: req.data ?? undefined, credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
    return { status: res.status, statusText: res.statusText, body: await res.text() };
  } catch (e) {
    return { error: String(e?.message ?? e) };
  }
}
const TW_UA_RULE = 400001;
async function ensureTwitchUaRule() {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [TW_UA_RULE],
    addRules: [
      {
        id: TW_UA_RULE,
        priority: 100,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "User-Agent", operation: "set", value: "node" },
            { header: "Origin", operation: "remove" },
            { header: "Referer", operation: "remove" },
          ],
        },
        // tabIds -1 = タブではない通信（この拡張機能のバックグラウンドの fetch）
        condition: { requestDomains: ["twitch.tv", "ttvnw.net"], tabIds: [-1], resourceTypes: ["xmlhttprequest", "other"] },
      },
    ],
  });
}
ensureTwitchUaRule().catch(() => {});

async function twStatus() {
  const s = await getSettings();
  const t = await pickTwitch();
  return {
    on: s.twitch,
    mode: t.mode,
    active: t.mode === "latest" ? t.newer.version : t.bundled,
    bundled: t.bundled,
    latest: t.twLatest ? { version: t.twLatest.version, fetchedAt: t.twLatest.fetchedAt } : null,
    newer: t.newer ? t.newer.version : null,
    userScripts: t.can,
    follow: await getTwFollow(),
  };
}

// サイトごとの広告対策（AdGuard のページの中のルール）
const onTokens = setupSites({ getSettings, siteOf });

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "adguard" || a.name === "firstcheck") {
    const why = a.name === "firstcheck" ? "インストール" : "定期";
    checkAdGuard(why);
    checkTwitch(why);
    checkSites(why);
  }
  if (a.name === "selfcheck") selfCheck();
});
async function ensureAlarm() {
  await chrome.alarms.clear("autofix"); // v2 の名残
  if (!(await chrome.alarms.get("adguard"))) chrome.alarms.create("adguard", { delayInMinutes: 1, periodInMinutes: CHECK_MIN });
  if (!(await chrome.alarms.get("selfcheck"))) chrome.alarms.create("selfcheck", { delayInMinutes: 1, periodInMinutes: 1 });
}

// ---- 止めた数（今日・累計）----
// 自分で読み込んだ拡張機能なので、Chromeの「ルールに当たった」通知（onRuleMatchedDebug）が使える
const today = () => new Date().toLocaleDateString("sv-SE"); // 2026-11-29 の形（パソコンの時刻）
let pending = 0;
let flushTimer = null;
async function flushCounts() {
  flushTimer = null;
  const n = pending;
  pending = 0;
  if (!n) return;
  const { counts = { day: today(), today: 0, total: 0 } } = await chrome.storage.local.get("counts");
  if (counts.day !== today()) Object.assign(counts, { day: today(), today: 0 });
  counts.today += n;
  counts.total += n;
  await chrome.storage.local.set({ counts });
}
// 自分で足したルール（_dynamic）のうち数えるのは「止める」ものだけ。サイトごとのOFF・ad_status.js などの「通す」ものは数えない
let dynBlockIds = null;
async function refreshDynBlockIds() {
  dynBlockIds = new Set((await chrome.declarativeNetRequest.getDynamicRules()).filter((r) => r.action.type === "block").map((r) => r.id));
}
async function countable(rule) {
  if (rule.rulesetId !== "_dynamic") return true;
  if (!dynBlockIds) await refreshDynBlockIds();
  return dynBlockIds.has(rule.ruleId);
}
chrome.declarativeNetRequest.onRuleMatchedDebug?.addListener(async (info) => {
  if (!(await countable(info.rule))) return;
  pending += 1;
  flushTimer ??= setTimeout(flushCounts, 2000);
});
async function getCounts() {
  await flushCounts();
  const { counts = { day: today(), today: 0, total: 0 } } = await chrome.storage.local.get("counts");
  return counts.day === today() ? counts : { ...counts, today: 0 };
}
// AdGuard のルールをすり抜けて YouTube の広告が流れた回数（youtube-page.js が知らせてくる）
async function countYt(key) {
  const { [key]: c = { day: today(), today: 0, total: 0 } } = await chrome.storage.local.get(key);
  if (c.day !== today()) Object.assign(c, { day: today(), today: 0 });
  c.today += 1;
  c.total += 1;
  await chrome.storage.local.set({ [key]: c });
}
const todayOf = (c = { day: today(), today: 0, total: 0 }) => (c.day === today() ? c : { ...c, today: 0 });

// ---- ツールバーのアイコン: OFFにしたサイトでは灰色 ----
const ICON_ON = { 16: "icons/16.png", 32: "icons/32.png" };
const ICON_OFF = { 16: "icons/off-16.png", 32: "icons/off-32.png" };
export function siteOf(host) {
  const parts = host.split(".");
  const n = /\.(co|ne|or|ac|go|gr|ed|lg)\.jp$|\.(co|com|org|net)\.(uk|au|kr|tw|cn)$/.test(host) ? 3 : 2;
  return parts.slice(-n).join(".");
}
async function updateIcon(tabId, url) {
  let off = false;
  try {
    const u = new URL(url);
    if (u.protocol === "http:" || u.protocol === "https:") off = (await getSettings()).disabledSites.includes(siteOf(u.hostname));
  } catch {
    /* chrome:// など */
  }
  await chrome.action.setIcon({ tabId, path: off ? ICON_OFF : ICON_ON }).catch(() => {});
}
async function updateAllIcons() {
  for (const t of await chrome.tabs.query({})) if (t.id !== undefined && t.url) await updateIcon(t.id, t.url);
}
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.url || change.status === "loading") updateIcon(tabId, tab.url ?? "");
});
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const t = await chrome.tabs.get(tabId).catch(() => null);
  if (t?.url) updateIcon(tabId, t.url);
});

chrome.runtime.onInstalled.addListener(async () => {
  // v2 までの「自動修正・切り替え」の記録は使わない。取り込んだ版も、作り直すために一度捨てる
  await chrome.storage.local.remove(["autofix", "ytRules", "ytPick", "ytHealth", "ytLatest", "ytFollow", "twLatest", "twFollow", "siteLatest", "siteLatestMeta"]);
  await ensureAlarm();
  await chrome.declarativeNetRequest.setExtensionActionOptions({ displayActionCountAsBadgeText: true });
  await chrome.action.setBadgeBackgroundColor({ color: "#007048" });
  await chrome.action.setBadgeTextColor?.({ color: "#ffffff" });
  await apply();
  await updateAllIcons();
  // 最新版の確認（大きなフィルタの解析）は、開いたばかりのページの邪魔をしないよう30秒後に
  chrome.alarms.create("firstcheck", { delayInMinutes: 0.5 });
});
chrome.runtime.onStartup.addListener(async () => {
  await ensureAlarm();
  await apply();
  await updateAllIcons();
});

async function ytStatus() {
  const s = await getSettings();
  const p = await pickYouTube();
  const active = p.mode === "latest" ? p.newer : p.bundle;
  const { ytAds, ytWarn } = await chrome.storage.local.get(["ytAds", "ytWarn"]);
  const meta = (r) => r && { version: r.version, timeUpdated: r.timeUpdated };
  return {
    on: s.youtube && !s.disabledSites.includes("youtube.com"),
    mode: p.mode,
    active: { ...meta(active), counts: active.counts },
    bundle: meta(p.bundle),
    latest: p.ytLatest ? { ...meta(p.ytLatest), fetchedAt: p.ytLatest.fetchedAt, changedAt: p.ytLatest.changedAt, sameAsBundle: p.ytLatest.hash === p.bundle.hash } : null,
    newer: meta(p.newer),
    userScripts: p.can,
    follow: await getFollow(),
    ads: todayOf(ytAds),
    warn: todayOf(ytWarn),
    periodMin: CHECK_MIN,
  };
}

// ポップアップ・ページからの依頼
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  (async () => {
    if (msg.type === "get") {
      reply({ settings: await getSettings() });
    } else if (msg.type === "set") {
      await chrome.storage.local.set({ settings: msg.settings });
      await apply();
      await updateAllIcons();
      reply({ ok: true });
    } else if (msg.type === "blockedOnTab") {
      try {
        const { rulesMatchedInfo } = await chrome.declarativeNetRequest.getMatchedRules({ tabId: msg.tabId });
        let n = 0;
        for (const m of rulesMatchedInfo) if (await countable(m.rule)) n++;
        reply({ count: n });
      } catch {
        reply({ count: null });
      }
    } else if (msg.type === "counts") {
      reply(await getCounts());
    } else if (msg.type === "twFetch") {
      reply(await twFetch(msg.req, _sender));
    } else if (msg.type === "genericTokens") {
      reply({ n: await onTokens(msg, _sender) });
    } else if (msg.type === "siteStatus") {
      reply(await siteStatus());
    } else if (msg.type === "twStatus") {
      reply(await twStatus());
    } else if (msg.type === "twCheckNow") {
      const r = await checkTwitch("manual");
      await apply();
      reply({ ...r, status: await twStatus() });
    } else if (msg.type === "ytStatus") {
      reply(await ytStatus());
    } else if (msg.type === "ytCheckNow") {
      const r = await checkAdGuard("manual");
      await apply(); // 「ユーザー スクリプトを許可」をONにした直後でも反映されるように
      reply({ ...r, status: await ytStatus() });
    } else if (msg.type === "ytAdSeen" || msg.type === "ytWarnSeen") {
      await countYt(msg.type === "ytAdSeen" ? "ytAds" : "ytWarn");
      reply({ ok: true });
    }
  })();
  return true;
});
