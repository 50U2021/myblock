import { ICONS } from "./icons.js";

const FEATURES = [
  { key: "youtube", icon: "video", name: "YouTube", desc: "AdGuard のルールで動画広告を消す" },
  { key: "twitch", icon: "live", name: "Twitch", desc: "広告なし・高画質の映像に差し替える" },
  { key: "cosmetic", icon: "eyeOff", name: "サイトごとの広告対策", desc: "AdGuard のルールで広告枠・広告スクリプトを消す" },
];
const LISTS = [
  { id: "hagezi_pro", name: "HaGeZi Pro", desc: "広告・トラッカーの定番" },
  { id: "adguard_dns", name: "AdGuard DNS filter", desc: "AdGuard公式" },
  { id: "adguard_base", name: "AdGuard Base filter", desc: "広告の取り口の住所（AdGuard が Chrome 用に変換）" },
  { id: "adguard_ja", name: "AdGuard 日本語フィルタ", desc: "日本のサイト向け" },
];

const send = (msg) => chrome.runtime.sendMessage(msg);
const $ = (s) => document.querySelector(s);
const nf = new Intl.NumberFormat("ja-JP");
const man = (n) => (n >= 10_000 ? `${(n / 10_000).toFixed(1).replace(/\.0$/, "")}万` : nf.format(n));
const icon = (name) => ICONS[name] ?? "";

function siteOf(host) {
  const parts = host.split(".");
  const n = /\.(co|ne|or|ac|go|gr|ed|lg)\.jp$|\.(co|com|org|net)\.(uk|au|kr|tw|cn)$/.test(host) ? 3 : 2;
  return parts.slice(-n).join(".");
}

// ?tab=<id> は動作確認用（ポップアップを普通のタブで開いた時に、どのタブの情報を出すか）
const tabParam = new URLSearchParams(location.search).get("tab");
const [tab] = tabParam ? [await chrome.tabs.get(Number(tabParam))] : await chrome.tabs.query({ active: true, currentWindow: true });
let host = "";
try {
  const u = new URL(tab?.url ?? "");
  if (u.protocol === "http:" || u.protocol === "https:") host = siteOf(u.hostname);
} catch {
  /* chrome:// など */
}
let { settings } = await send({ type: "get" });
let stats = {};
try {
  stats = await (await fetch(chrome.runtime.getURL("rules/stats.json"))).json();
} catch {
  /* なくても動く */
}

$("#ver").textContent = `v${chrome.runtime.getManifest().version}`;
$("#reload-icon").innerHTML = icon("rotate");

// favicon（取れなければ地球のかわりに盾）
const fav = $("#favicon");
if (host && tab?.favIconUrl?.startsWith("https://")) {
  const img = document.createElement("img");
  img.src = tab.favIconUrl;
  img.alt = "";
  img.onerror = () => (fav.innerHTML = icon("shieldCheck"));
  fav.append(img);
} else {
  fav.innerHTML = icon(host ? "shieldCheck" : "ban");
}

function switchEl(checked, label, onChange, disabled = false) {
  const wrap = document.createElement("label");
  wrap.className = "switch";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = checked;
  input.disabled = disabled;
  input.setAttribute("aria-label", label);
  input.addEventListener("change", () => onChange(input.checked));
  wrap.append(input, document.createElement("span"));
  return wrap;
}

function itemEl({ iconName, title, desc, control }) {
  const row = document.createElement("div");
  row.className = "item";
  const ico = document.createElement("span");
  ico.className = "ico";
  ico.innerHTML = icon(iconName);
  const text = document.createElement("div");
  text.className = "text";
  const t = document.createElement("p");
  t.className = "title";
  t.textContent = title;
  const d = document.createElement("p");
  d.className = "desc";
  d.textContent = desc;
  text.append(t, d);
  row.append(ico, text, control);
  return row;
}

let changed = false;
async function save() {
  await send({ type: "set", settings });
  changed = true;
  render();
}

// サイトごとの広告対策: 閉じた別タブの広告の数
let siteDesc = "";
send({ type: "siteStatus" }).then((st) => {
  const n = st?.popupsClosed;
  siteDesc = `AdGuard のルール · 閉じた別タブの広告 今日${n?.day === new Date().toLocaleDateString("sv-SE") ? n.today : 0}回`;
  render();
});
// Twitch: 使っている vaft の版（同梱 / 自動で取り込んだ最新）
let twDesc = "";
send({ type: "twStatus" }).then((t) => {
  if (!t) return;
  twDesc = `vaft ${t.active}（${t.mode === "latest" ? "取り込んだ最新" : "同梱"}）${t.newer && !t.userScripts ? " · 新しい版は許可が必要" : ""}${t.follow.status === "error" ? " · 確認に失敗" : ""}`;
  render();
});
function render() {
  const off = Boolean(host) && settings.disabledSites.includes(host);
  const state = !host ? "na" : off ? "off" : "on";
  $("#hero").dataset.state = state;
  $("#host").textContent = host || "このページは対象外";
  $("#state-icon").innerHTML = icon(state === "on" ? "shieldCheck" : state === "off" ? "shieldOff" : "ban");
  $("#state-text").textContent = state === "on" ? "保護中" : state === "off" ? "このサイトではOFF" : "ブロックしないページ";
  const toggle = $("#site-toggle");
  toggle.checked = state === "on";
  toggle.disabled = !host;
  $("#notice").hidden = !(changed && host);

  const features = $("#features");
  features.replaceChildren(
    ...FEATURES.map((f) =>
      itemEl({
        iconName: f.icon,
        title: f.name,
        desc: f.key === "twitch" && twDesc ? twDesc : f.key === "cosmetic" && siteDesc ? siteDesc : f.desc,
        control: switchEl(Boolean(settings[f.key]), f.name, (v) => {
          settings[f.key] = v;
          save();
        }),
      }),
    ),
  );
  const lists = $("#lists");
  lists.replaceChildren(
    ...LISTS.map((l) =>
      itemEl({
        iconName: "list",
        title: l.name,
        desc: stats[l.id] ? `${man(stats[l.id].domains)}ドメイン · ${l.desc}` : l.desc,
        control: switchEl(settings.lists[l.id] !== false, l.name, (v) => {
          settings.lists[l.id] = v;
          save();
        }),
      }),
    ),
  );
}

$("#site-toggle").addEventListener("change", (e) => {
  const set = new Set(settings.disabledSites);
  if (e.target.checked) set.delete(host);
  else set.add(host);
  settings.disabledSites = [...set];
  save();
});
$("#reload").addEventListener("click", async () => {
  if (tab?.id !== undefined) await chrome.tabs.reload(tab.id);
  window.close();
});

render();

// ---- YouTube（AdGuard のルール）----
const ago = (ms) => {
  const m = Math.round((Date.now() - ms) / 60_000);
  if (m < 1) return "たった今";
  if (m < 60) return `${m}分前`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}時間前` : `${Math.round(h / 24)}日前`;
};
const day = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}/${d.getDate()}`;
};
async function renderYouTube(st) {
  st ??= await send({ type: "ytStatus" });
  const f = st.follow;
  const good = st.on && f.status !== "error";
  $("#yt-icon").innerHTML = icon(f.status === "checking" ? "rotate" : !st.on ? "shieldOff" : good ? "shieldCheck" : "ban");
  $("#yt-icon").className = `ico ${good ? "ok" : "bad"}`;
  $("#yt-title").textContent = `AdGuard ${st.active.version}`;
  $("#yt-sub").textContent = !st.on ? "YouTube 対策はOFF" : st.mode === "latest" ? "取り込んだ最新の版で動作中" : "同梱の版で動作中";
  const rows = [
    ["使用中", `${st.mode === "latest" ? "取り込んだ最新" : "同梱"}（${day(st.active.timeUpdated)} 公開）`],
    ["最新との差", !st.latest ? "まだ確認していない" : st.mode === "latest" ? "なし（最新を使用中）" : st.newer ? `新しい版 ${st.newer.version} あり` : "なし（中身は同じ）"],
    f.status === "error"
      ? ["確認", `失敗: ${f.error}（今の版のまま動作中）`, "bad"]
      : ["確認", `${st.periodMin / 60}時間ごと${f.checkedAt ? ` · 最後 ${ago(f.checkedAt)}` : ""}`],
    ["すり抜けた広告", `今日 ${st.ads.today}回 · 累計 ${st.ads.total}回`],
    ["検知の警告", `今日 ${st.warn.today}回 · 累計 ${st.warn.total}回`, st.warn.today ? "bad" : ""],
  ];
  $("#yt-meta").replaceChildren(
    ...rows.flatMap(([k, v, cls]) => {
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = v;
      if (cls) dd.className = cls;
      return [dt, dd];
    }),
  );
  $("#yt-perm").hidden = st.userScripts || !st.on;
  $("#yt-perm-desc").textContent = `${st.newer ? `新しい版（${st.newer.version}）を使う` : "AdGuard の新しい版を自動で取り込む"}のに必要です。OFFの間は同梱の版で動きます`;
}
$("#yt-now").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  $("#yt-title").textContent = "AdGuard の新しい版を確認中…";
  $("#yt-icon").innerHTML = icon("rotate");
  const before = (await send({ type: "ytStatus" })).active.version;
  const r = await send({ type: "ytCheckNow" });
  if (r.changed || r.status.active.version !== before) changed = true; // 反映には読み込み直しが必要
  btn.disabled = false;
  render();
  renderYouTube(r.status);
});
$("#yt-open").addEventListener("click", () => chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` }));
renderYouTube();

// 数字
const [{ count }, counts] = await Promise.all([
  tab?.id !== undefined ? send({ type: "blockedOnTab", tabId: tab.id }) : Promise.resolve({ count: null }),
  send({ type: "counts" }),
]);
$("#page-count").textContent = count == null ? "—" : nf.format(count);
$("#today").textContent = nf.format(counts?.today ?? 0);
$("#total").textContent = nf.format(counts?.total ?? 0);
const updated = Object.values(stats)[0]?.updatedAt;
const totalDomains = Object.values(stats).reduce((a, s) => a + s.domains, 0);
$("#foot").textContent = totalDomains
  ? `リスト計 ${man(totalDomains)}ドメイン${updated ? ` · ${new Date(updated).toLocaleDateString("ja-JP")} 更新` : ""}`
  : "";
