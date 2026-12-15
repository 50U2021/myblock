// Twitch（拡張機能の世界で動く）: vaft の「ブラウザではない取り方」の依頼を、バックグラウンドに取り次ぐ（twitch-wrap.js を参照）
(() => {
  const CH = "myblock-twgm-7f3a9c1e";
  document.addEventListener(`${CH}-req`, async (e) => {
    let req;
    try {
      req = JSON.parse(e.detail);
    } catch {
      return;
    }
    let answer;
    try {
      answer = await chrome.runtime.sendMessage({ type: "twFetch", req });
    } catch (err) {
      answer = { error: String(err?.message ?? err) };
    }
    document.dispatchEvent(new CustomEvent(`${CH}-res`, { detail: JSON.stringify({ id: req.id, ...answer }) }));
  });
})();
