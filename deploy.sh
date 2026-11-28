#!/usr/bin/env bash
# Runs ON THE DROPLET (called over SSH by .github/workflows/deploy-backend.yml).
# Pulls the latest main, installs packages only when they changed, restarts the app with pm2 and checks that it answers.
# If the new version does not become healthy it goes back to the previous commit automatically.
set -euo pipefail

APP_DIR="${APP_DIR:-/var/www/DarhubBackend}"
APP_NAME="${APP_NAME:-darhub-backend}"          # the pm2 name: `pm2 list`
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:5678/health}"
BRANCH="${BRANCH:-main}"

cd "$APP_DIR"
PREV=$(git rev-parse HEAD)

# Never run over files somebody edited by hand on the server
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "ERROR: files on the server were edited by hand (git status shows them). Deploy stopped, nothing was changed."
  exit 1
fi

git fetch origin "$BRANCH"
git merge --ff-only "origin/$BRANCH"
NEW=$(git rev-parse HEAD)
echo "Deploying $PREV -> $NEW"

packages_changed() {
  git diff --name-only "$PREV" "$NEW" | grep -qE '^package(-lock)?\.json$'
}

# Install packages only when package.json / package-lock.json changed
if packages_changed; then
  echo "Packages changed: npm ci"
  npm ci --omit=dev
fi

pm2 restart "$APP_NAME" --update-env

# Wait up to 60 seconds for the app to answer (/health also checks the database)
for _ in $(seq 1 30); do
  if curl -fsS "$HEALTH_URL" >/dev/null 2>&1; then
    echo "Healthy. Deploy finished: $NEW"
    exit 0
  fi
  sleep 2
done

echo "ERROR: the new version did not become healthy. Going back to $PREV"
git reset --hard "$PREV"
if packages_changed; then npm ci --omit=dev; fi
pm2 restart "$APP_NAME" --update-env
exit 1
