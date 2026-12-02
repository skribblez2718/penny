#!/usr/bin/env bash
# Explicit Chromium provisioning; never invoked by default make setup.
# No playwright install-deps or dynamic bunx package installation.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec node "$SCRIPT_DIR/browser-setup.mjs" "$@"
