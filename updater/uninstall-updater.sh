#!/bin/bash
# MyBlock の自動更新を外す
PLIST="${HOME}/Library/LaunchAgents/com.myblock.updater.plist"
launchctl bootout "gui/$(id -u)" "${PLIST}" 2>/dev/null || true
rm -f "${PLIST}"
rm -rf "${HOME}/Library/Application Support/MyBlock"
echo "外しました（MyBlock 本体はそのまま）"
