#!/usr/bin/env bash
# ============================================================
#  JobLai one-click installer (macOS / Linux)
#  Idempotent: safe to re-run.
# ============================================================
set -e
cd "$(dirname "$0")"
echo "============================================"
echo "  JobLai installer (job-hunting companion)"
echo "============================================"

# ---- 1. Node 22 ----
NODE_BIN=""
if command -v node >/dev/null 2>&1; then
  NV=$(node --version)
  if [[ "$NV" == v22.* ]]; then NODE_BIN=$(command -v node); fi
fi
if [[ -z "$NODE_BIN" ]]; then
  for d in "$HOME/.nvm/versions/node"/v22*/bin/node /usr/local/bin/node /opt/homebrew/bin/node; do
    if [[ -x "$d" && "$("$d" --version)" == v22.* ]]; then NODE_BIN="$d"; break; fi
  done
fi
if [[ -z "$NODE_BIN" ]]; then
  echo "[MISS] Node.js 22 not found. Install first:"
  echo "  brew install node@22    /    nvm install 22"
  exit 1
fi
echo "[OK] Node: $NODE_BIN"

# ---- 2. config ----
[[ -f config.json ]] || { cp config.example.json config.json; echo "[OK] config.json created"; }

# ---- 3. deploy plugin + skill ----
if [[ -d "$HOME/.dsh" ]]; then
  mkdir -p "$HOME/.dsh/profiles/web/node_modules/@joblai"
  rm -rf "$HOME/.dsh/profiles/web/node_modules/@joblai/dsh-ui"
  cp -r apps/dsh-ui "$HOME/.dsh/profiles/web/node_modules/@joblai/dsh-ui"
  echo "[OK] DSH dock plugin deployed"
else
  echo "[SKIP] DSH not detected - LLM features need it (see README)"
fi
if [[ ! -d "$HOME/.agents/skills/joblai" ]]; then
  mkdir -p "$HOME/.agents/skills"
  cp -r skills/joblai "$HOME/.agents/skills/joblai"
  echo "[OK] joblai skill deployed"
fi

# ---- 4. start ----
echo
echo "All set. Starting JobLai at http://127.0.0.1:8601 ..."
( sleep 2 && (open http://127.0.0.1:8601 2>/dev/null || xdg-open http://127.0.0.1:8601 2>/dev/null || true) ) &
exec "$NODE_BIN" --experimental-sqlite apps/job-server/src/index.js
