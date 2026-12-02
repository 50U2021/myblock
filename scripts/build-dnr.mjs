#!/usr/bin/env node
// AdGuard が自分で Chrome（MV3）用に変換した通信のルール（@adguard/dnr-rulesets）を取り込む。
//   rules/adguard_base.json … AdGuard Base filter（約7.6万本: 広告の取り口の住所・サイトごとの例外など）
//   rules/adguard_ja.json   … AdGuard 日本語フィルタ
//   web-accessible-resources/redirects/ … 広告スクリプトの代わりに返す「空の部品」（AdGuard の redirect）
//   npm i -D @adguard/dnr-rulesets@latest && node scripts/build-dnr.mjs
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const pkgDir = join(root, "node_modules/@adguard/dnr-rulesets");
const version = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")).version;
const out = {};
for (const [id, name] of [[2, "adguard_base"], [7, "adguard_ja"]]) {
  const src = join(pkgDir, `dist/filters/chromium-mv3/declarative/ruleset_${id}/ruleset_${id}.json`);
  const rules = JSON.parse(readFileSync(src, "utf8"))
    .filter((r) => r.condition?.urlFilter !== "dummy.rule.adguard.com") // AdGuard 用の目印
    .map(({ metadata, ...r }) => r);
  writeFileSync(join(root, `rules/${name}.json`), JSON.stringify(rules));
  // 「止める」以外のルールのID（別タブの広告を閉じる時の判定に使う）
  const notBlock = rules.filter((r) => !['block', 'redirect'].includes(r.action.type)).map((r) => r.id);
  out[name] = { rules: rules.length, regex: rules.filter((r) => r.condition.regexFilter).length, notBlock };
}
mkdirSync(join(root, "web-accessible-resources/redirects"), { recursive: true });
cpSync(join(root, "node_modules/@adguard/scriptlets/dist/redirect-files"), join(root, "web-accessible-resources/redirects"), { recursive: true });
const stats = JSON.parse(readFileSync(join(root, "rules/stats.json"), "utf8"));
stats.adguard_dnr = { version, ...out, updatedAt: new Date().toISOString() };
writeFileSync(join(root, "rules/stats.json"), JSON.stringify(stats, null, 1));
console.log(`@adguard/dnr-rulesets ${version}:`, Object.entries(out).map(([k, v]) => `${k} ${v.rules}`).join(" / "));
