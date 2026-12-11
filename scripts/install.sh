#!/usr/bin/env bash
# Install pinned Harbor 0.28.0 and Pi 1.9.0, and link the router into Pi's global extensions.
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v uv >/dev/null; then curl -LsSf https://astral.sh/uv/install.sh | sh; export PATH="$HOME/.local/bin:$PATH"; fi
uv tool install --force "harbor==0.28.0"
# Slow laptops: `docker info` can take >10 s, and Harbor then says Docker is off. Raise that wait to 60 s (KNOWN_GAPS 13).
HB=$(ls ~/.local/share/uv/tools/harbor/lib/python3*/site-packages/harbor/environments/docker/docker.py 2>/dev/null || true)
[ -n "$HB" ] && sed -i 's/timeout=10,/timeout=60,/' "$HB"
if ! command -v node >/dev/null; then
  curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
  export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm install 22
fi
npm install -g "@earendil-works/pi-coding-agent@1.9.0"
mkdir -p "$HOME/.pi/agent/extensions"
ln -sfn "$PWD/router" "$HOME/.pi/agent/extensions/copper-router"
echo "harbor: $(harbor --version 2>/dev/null || echo 'open a new terminal')"
echo "pi: $(pi --version 2>/dev/null | tail -1)"
