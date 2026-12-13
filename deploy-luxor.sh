#!/bin/bash
# Redeploy code to the running Luxor sandbox. Keeps the sandbox's data file.
# Usage: ./deploy-luxor.sh   (needs LUXOR_API_KEY in .env and `luxor sandbox set <id>` done once)
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.local/bin:$PATH"
export LUXOR_API_KEY=$(grep '^LUXOR_API_KEY=' .env | cut -d= -f2-)
TMP=$(mktemp -d)
tar czf "$TMP/app.tgz" package.json src public
grep -vE '^(LUXOR_API_KEY|PORT)=' .env > "$TMP/deploy.env"; echo 'PORT=3001' >> "$TMP/deploy.env"
luxor sandbox write --path app.tgz --data-file "$TMP/app.tgz"
luxor sandbox write --path deploy.env --data-file "$TMP/deploy.env"
# Stop the old server in its own call: a single command that both names the
# server path and kills by that path would kill itself.
luxor sandbox exec -c 'pkill -9 -f "[s]rc/server.js"; sleep 1; echo stopped' || true
luxor sandbox exec -c 'mkdir -p santas-list && tar xzf app.tgz -C santas-list && mv deploy.env santas-list/.env && chmod 600 santas-list/.env && cd santas-list && (nohup node --env-file-if-exists=.env src/server.js > server.log 2>&1 &); sleep 2; cat server.log'
rm -rf "$TMP"
