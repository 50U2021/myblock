#!/usr/bin/env node
// 同梱する YouTube 対策を作る。AdGuard Base filter（Chrome 版）から YouTube 向けのルールを取り出して、
//   src/yt-adguard.js       … ページに入れる1本のスクリプト（「ユーザー スクリプトを許可」がOFFでも動く）
//   rules/yt-adguard.json   … 版の情報と、通信のルール
// にする。MyBlock を新しく配る時に1回走らせる。
//   node scripts/build-yt-bundle.mjs           （最新のフィルタを取得して作る）
//   node scripts/build-yt-bundle.mjs <file>    （手元にあるフィルタのファイルから作る）
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FILTER_URL, ingest } from "../src/adguard-yt.js";
import { SCRIPTLETS_VERSION } from "../src/vendor/scriptlets.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const file = process.argv[2];
let text;
if (file) text = readFileSync(file, "utf8");
else {
  const res = await fetch(FILTER_URL);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  text = await res.text();
}
const r = ingest(text);
if (r.error) {
  console.error(r.error);
  process.exit(1);
}

const js = `// 自動で作ったファイル（scripts/build-yt-bundle.mjs）。手で直さない
// 中身: AdGuard Base filter ${r.version}（${r.timeUpdated} 公開）の YouTube 向けルール
// ルール: AdguardFilters（GPL-3.0） / ルールを動かす部品: @adguard/scriptlets ${SCRIPTLETS_VERSION}（GPL-3.0）。全文は LICENSES/
(() => {
  const h = location.hostname;
  const on = (ds) => ds.some((d) => h === d || h.endsWith("." + d));
${r.groups.map((g) => `  if (on(${JSON.stringify(g.hosts)})) {\n${g.code}\n  }`).join("\n")}
})();
`;
writeFileSync(`${root}src/yt-adguard.js`, js);
const meta = { version: r.version, timeUpdated: r.timeUpdated, builtAt: new Date().toISOString(), hash: r.hash, scriptlets: SCRIPTLETS_VERSION, counts: r.counts, network: r.network };
writeFileSync(`${root}rules/yt-adguard.json`, `${JSON.stringify(meta, null, 1)}\n`);
console.log(`AdGuard Base filter ${r.version}（${r.timeUpdated}）→ scriptlet ${r.counts.scriptlets}件・JS ${r.counts.js}件・見た目 ${r.counts.css}件・通信 ${r.counts.network}件（組み立てに失敗 ${r.counts.failed}件）`);
console.log(`src/yt-adguard.js ${(Buffer.byteLength(js) / 1024).toFixed(0)}KB`);
