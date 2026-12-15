#!/usr/bin/env node
// 同梱する Twitch 対策（scamorza/TwitchAdBlock の vaft）を最新にする。
// GM_xmlhttpRequest の代わり（twitch-wrap.js）で包んで src/twitch-vaft.js に書き出す。
//   node scripts/build-twitch.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { wrapTwitch } from "../src/twitch-wrap.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const res = await fetch("https://raw.githubusercontent.com/scamorza/TwitchAdBlock/master/vaft.user.js");
if (!res.ok) throw new Error(`HTTP ${res.status}`);
const code = await res.text();
const version = code.match(/^\/\/\s*@version\s+(\S+)/m)?.[1];
if (!version || !code.includes("scamorza/TwitchAdBlock")) throw new Error("vaft の改良版ではない");
const head = `// Twitch の広告対策（ページ本体の世界で動く）。自動で作ったファイル（scripts/build-twitch.mjs）
// 中身は scamorza/TwitchAdBlock の vaft（TwitchAdSolutions の改良版。MITライセンス。全文は LICENSES/TwitchAdSolutions.txt）を、
// GM_xmlhttpRequest の代わり（src/twitch-wrap.js）で包んだもの。
// 広告の印が出たら、広告の入っていない予備の映像（ブラウザではない取り方で取る）で埋める。
`;
writeFileSync(`${root}src/twitch-vaft.js`, head + wrapTwitch(code, version));
console.log(`vaft ${version} を同梱しました`);
