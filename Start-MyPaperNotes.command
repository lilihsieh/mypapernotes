#!/bin/bash
set -eu
cd -- "$(dirname -- "$0")"
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'; then
  printf '%s\n' '此啟動器需使用 Node.js 22 或更新版本。請從 https://nodejs.org/ 安裝 LTS 版。' '本程式不會自動安裝任何軟體。'
  read -r -p "按 Return 關閉。" _
  exit 1
fi
exec node scripts/local.mjs --open
