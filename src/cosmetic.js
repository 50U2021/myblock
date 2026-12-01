// どのサイトにも使う AdGuard の広告枠ルールのうち、このページにある class / id に関係するものだけを入れてもらう。
// （1.4万個の全部を毎ページに入れると重いので、ページに実際に出てきた目印のぶんだけ。後から増えた要素も見張る）
(() => {
  const sent = new Set();
  let pending = new Set();
  let timer = null;
  const collect = (root) => {
    const els = root.querySelectorAll ? root.querySelectorAll("[id],[class]") : [];
    const add = (el) => {
      if (el.id) pending.add(`#${el.id}`);
      for (const c of el.classList ?? []) pending.add(`.${c}`);
    };
    if (root.nodeType === 1) add(root);
    for (const el of els) add(el);
  };
  const flush = () => {
    timer = null;
    const tokens = [...pending].filter((t) => !sent.has(t));
    pending = new Set();
    if (!tokens.length) return;
    for (const t of tokens) sent.add(t);
    chrome.runtime.sendMessage({ type: "genericTokens", tokens }).catch(() => {});
  };
  const later = (ms) => (timer ??= setTimeout(flush, ms));
  const start = () => {
    collect(document);
    flush();
    new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.type === "attributes") collect(m.target);
        else for (const n of m.addedNodes) if (n.nodeType === 1) collect(n);
      }
      later(200);
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "id"] });
  };
  if (document.readyState === "loading") {
    // 読み込み中でも、早めに1回送る
    setTimeout(() => {
      collect(document);
      flush();
    }, 50);
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else start();
})();
