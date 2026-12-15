// Twitch の vaft 改良版（2.3.2〜）は、予備の映像を「ブラウザではない取り方」で取りに行く。
// Twitch はブラウザから来たように見える取り方にだけ広告を縫い込むため（ログインなし・Cookie なし・User-Agent は node）。
// 本来はユーザースクリプト管理ソフトの GM_xmlhttpRequest を使う。MyBlock ではその代わりを用意する:
//   ページ（vaft）→ DOM のイベント → twitch-bridge.js（拡張機能の世界）→ バックグラウンドの fetch（Cookie なし、User-Agent は DNR で node に）
// このファイルは拡張機能（service worker）と、同梱を作るスクリプト（scripts/build-twitch.mjs, Node）の両方から読み込む。
export const TW_CHANNEL = "myblock-twgm-7f3a9c1e";

export function wrapTwitch(code, version) {
  const shim = `
const unsafeWindow = window;
const GM_info = { script: { version: ${JSON.stringify(version)} } };
const GM_xmlhttpRequest = (() => {
  let seq = 0;
  const pending = new Map();
  document.addEventListener("${TW_CHANNEL}-res", (e) => {
    let a;
    try { a = JSON.parse(e.detail); } catch { return; }
    const o = pending.get(a.id);
    if (!o) return;
    pending.delete(a.id);
    if (a.error) (o.onerror || (() => {}))({ error: a.error });
    else (o.onload || (() => {}))({ status: a.status, statusText: a.statusText || "", responseText: a.body, response: a.body });
  });
  return (o) => {
    const id = ++seq;
    pending.set(id, o);
    document.dispatchEvent(new CustomEvent("${TW_CHANNEL}-req", { detail: JSON.stringify({ id, method: o.method || "GET", url: o.url, headers: o.headers || {}, data: o.data ?? null }) }));
  };
})();
`;
  return `(function () {\n${shim}\n${code}\n})();\n`;
}
