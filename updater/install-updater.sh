#!/bin/bash
# MyBlock の自動更新を入れる（Mac・1回だけ）。
#   bash install-updater.sh <GitHubの置き場所 例: yourname/myblock> [MyBlockのフォルダ]
set -euo pipefail
REPO="${1:?GitHub の置き場所（例: yourname/myblock）を指定してください}"
DEST="${2:-$(cd "$(dirname "$0")/.." && pwd)}"
[ -f "${DEST}/manifest.json" ] || { echo "MyBlock のフォルダが見つかりません: ${DEST}"; exit 1; }
APP="${HOME}/Library/Application Support/MyBlock"
mkdir -p "${APP}" "${HOME}/Library/LaunchAgents" "${HOME}/Library/Logs"
cp "$(dirname "$0")/myblock-update.sh" "${APP}/myblock-update.sh"
chmod +x "${APP}/myblock-update.sh"
printf 'REPO=%q\nBRANCH=main\nDEST=%q\n' "${REPO}" "${DEST}" > "${APP}/updater.conf"
PLIST="${HOME}/Library/LaunchAgents/com.myblock.updater.plist"
cat > "${PLIST}" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.myblock.updater</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>${APP}/myblock-update.sh</string></array>
  <key>StartInterval</key><integer>3600</integer>
  <key>RunAtLoad</key><true/>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)" "${PLIST}" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "${PLIST}"
echo "入れました。置き場所: ${REPO} / フォルダ: ${DEST}"
echo "1時間ごとに確認します。記録: ~/Library/Logs/myblock-updater.log"
