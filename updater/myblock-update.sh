#!/bin/bash
# MyBlock の更新係（Mac）。launchd が1時間ごと（とログイン時）に動かす。
# 置き場所（GitHub）の manifest.json の版が手元と違えば、新しい版をダウンロードしてフォルダを差し替える。
# 差し替えると、MyBlock が自分で気づいて読み込み直す（🔄 を押すのと同じ）。
set -euo pipefail
CONF="${MYBLOCK_CONF:-${HOME}/Library/Application Support/MyBlock/updater.conf}"
# shellcheck source=/dev/null
source "${CONF}"   # REPO=owner/name  BRANCH=main  DEST=/Users/.../myblock-chrome
BRANCH="${BRANCH:-main}"
RAW_BASE="${RAW_BASE:-https://raw.githubusercontent.com/${REPO}/${BRANCH}}"
ZIP_URL="${ZIP_URL:-https://codeload.github.com/${REPO}/zip/refs/heads/${BRANCH}}"
LOG="${LOG:-${HOME}/Library/Logs/myblock-updater.log}"
log() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >> "${LOG}"; }
ver() { sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -1; }

local_v=$(ver < "${DEST}/manifest.json" 2>/dev/null || true)
# 版の確認は GitHub の API で（raw.githubusercontent.com は最大5分ほど古い控えを返すため）。だめなら raw で
API_URL="${API_URL:-https://api.github.com/repos/${REPO}/contents/manifest.json?ref=${BRANCH}}"
remote_v=$(curl -fsSL --max-time 30 -H "Accept: application/vnd.github.raw" "${API_URL}" 2>/dev/null | ver) || remote_v=""
[ -n "${remote_v}" ] || remote_v=$(curl -fsSL --max-time 30 "${RAW_BASE}/manifest.json" | ver) || { log "確認に失敗（通信）"; exit 0; }
[ -n "${remote_v}" ] || { log "確認に失敗（版が読めない）"; exit 0; }
if [ "${remote_v}" = "${local_v}" ]; then log "最新のまま（${local_v}）"; exit 0; fi

tmp=$(mktemp -d)
trap 'rm -rf "${tmp}"' EXIT
curl -fsSL --max-time 300 -o "${tmp}/src.zip" "${ZIP_URL}" || { log "ダウンロードに失敗"; exit 0; }
unzip -q "${tmp}/src.zip" -d "${tmp}/x" || { log "展開に失敗"; exit 0; }
new=$(dirname "$(find "${tmp}/x" -maxdepth 2 -name manifest.json | head -1)")
got=$(ver < "${new}/manifest.json")
[ "${got}" = "${remote_v}" ] || { log "中身の版が合わない（${got} / ${remote_v}）"; exit 0; }
[ -f "${new}/src/background.js" ] || { log "中身が足りない"; exit 0; }
mkdir -p "${DEST}"
rsync -a --delete --exclude "_metadata" "${new}/" "${DEST}/"
log "更新: ${local_v} → ${remote_v}"
# 更新係自身も新しくする（動いている途中のファイルを書き換えないよう、別名で作ってから置き換える）
self="${BASH_SOURCE[0]}"
if [ -f "${DEST}/updater/myblock-update.sh" ] && ! cmp -s "${DEST}/updater/myblock-update.sh" "${self}"; then
  cp "${DEST}/updater/myblock-update.sh" "${self}.new" && chmod +x "${self}.new" && mv "${self}.new" "${self}" && log "更新係も新しくした"
fi
