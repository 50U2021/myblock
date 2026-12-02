#!/usr/bin/env node
// 同梱する「サイトごとの広告対策」を作る。AdGuard の Base filter と日本語フィルタ（Chrome 版）から、
// ページの中のルール（広告枠の非表示・スクリプト）を取り出して rules/sites.json にする。
//   node scripts/build-sites.mjs                 （最新のフィルタを取得して作る）
//   node scripts/build-sites.mjs <2.txt> <7.txt>  （手元のファイルから作る）
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SITE_FILTERS, hashIndex, parseSites } from "../src/adguard-sites.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const files = process.argv.slice(2);
const texts = [];
for (const [i, f] of SITE_FILTERS.entries()) {
  const text = files[i] ? readFileSync(files[i], "utf8") : await (await fetch(f.url)).text();
  texts.push({ id: f.id, text });
}
const ix = parseSites(texts);
ix.hash = hashIndex(ix);
ix.builtAt = new Date().toISOString();
const json = JSON.stringify(ix);
writeFileSync(`${root}rules/sites.json`, json);
writeFileSync(`${root}rules/sites-meta.json`, JSON.stringify({ versions: ix.versions, hash: ix.hash, builtAt: ix.builtAt, counts: ix.counts }));
console.log(`版 ${JSON.stringify(ix.versions)} → ドメイン ${ix.counts.domains}・広告枠 ${ix.counts.css}・スクリプト ${ix.counts.js}・共通 ${ix.counts.generic}（使わない ${ix.counts.skipped}）`);
console.log(`rules/sites.json ${(json.length / 1024 / 1024).toFixed(1)}MB / 共通のうち常に入れるもの ${ix.high.length}`);
