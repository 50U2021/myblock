// YouTube（拡張機能の世界で動く）。広告を消すのは AdGuard のルール（yt-adguard.js / 取り込んだ最新の版）だけ。
// ここはページに一切手を出さず、「ルールをすり抜けて広告が流れた」「広告ブロッカーの警告が出た」回数を数えるだけ。
// （v3.0 までは広告枠を隠したり、流れた広告を早送りしたりしていたが、AdGuard はどちらもしない。YouTube に検知される元になるので外した）
(() => {
  let adNow = false;
  let warned = false;
  let url = location.href;
  const send = (type) => chrome.runtime.sendMessage({ type }).catch(() => {});
  setInterval(() => {
    if (location.href !== url) {
      url = location.href;
      warned = false;
    }
    const player = document.querySelector("#movie_player, .html5-video-player");
    const ad = Boolean(player && (player.classList.contains("ad-showing") || player.classList.contains("ad-interrupting")));
    if (ad && !adNow) send("ytAdSeen");
    adNow = ad;
    if (!warned && document.querySelector("ytd-enforcement-message-view-model")) {
      warned = true;
      send("ytWarnSeen");
    }
  }, 500);
})();
