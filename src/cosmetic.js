// 広告ドメインを止めた後に残る「空の広告枠」を隠す（どのサイトでも共通の、誤爆しにくいものだけ）
(() => {
  const SELECTORS = [
    "ins.adsbygoogle",
    ".adsbygoogle",
    "amp-ad",
    "amp-embed[type='taboola']",
    "iframe[id^='google_ads_iframe']",
    "div[id^='google_ads_iframe']",
    "div[id^='div-gpt-ad']",
    "iframe[src*='googlesyndication.com']",
    "iframe[src*='doubleclick.net']",
    "iframe[src*='amazon-adsystem.com']",
    "iframe[src*='adingo.jp']",
    "iframe[src*='i-mobile.co.jp']",
    "iframe[src*='microad.jp']",
    "iframe[src*='nend.net']",
    "div[id^='taboola-']",
    ".trc_rbox_container",
    "div[id^='outbrain_widget']",
    ".OUTBRAIN",
    "[data-google-query-id]",
  ];
  const style = document.createElement("style");
  style.dataset.myblock = "cosmetic";
  style.textContent = `${SELECTORS.join(",\n")} { display: none !important; }`;
  (document.head || document.documentElement).appendChild(style);
})();
