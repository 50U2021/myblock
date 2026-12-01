// MyBlock のバックグラウンド。設定（ON/OFF）に合わせて、ルールと各サイト用スクリプトの登録を切り替える。
import { CHECK_MIN, FILTER_URL, ingest, toMatches } from "./adguard-yt.js";

const DEFAULTS = {
  lists: { hagezi_pro: true, adguard_dns: true },
  cosmetic: true,
  youtube: true,
  twitch: true,
  twitchHQ: false, // 広告中も高画質（広告の間は映像が止まる）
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
  if (p.can) {
    const existing = await chrome.userScripts.getScripts();
    if (existing.length) await chrome.userScripts.unregister({ ids: existing.map((x) => x.id) });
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
    scripts.push({ id: "twitch-vaft", matches: ["*://*.twitch.tv/*"], js: s.twitchHQ ? ["src/twitch-hq.js", "src/twitch-vaft.js"] : ["src/twitch-vaft.js"], runAt: "document_start", world: "MAIN" });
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
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "adguard") checkAdGuard("定期");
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
  await chrome.storage.local.remove(["autofix", "ytRules", "ytPick", "ytHealth", "ytLatest", "ytFollow"]);
  await ensureAlarm();
  await chrome.declarativeNetRequest.setExtensionActionOptions({ displayActionCountAsBadgeText: true });
  await chrome.action.setBadgeBackgroundColor({ color: "#007048" });
  await chrome.action.setBadgeTextColor?.({ color: "#ffffff" });
  await apply();
  await updateAllIcons();
  checkAdGuard("インストール");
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
