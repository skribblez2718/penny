#!/usr/bin/env bash
# Chromium provisioning phase of canonical make setup (also callable directly).
# No playwright install-deps or dynamic bunx package installation.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec node "$SCRIPT_DIR/browser-setup.mjs" "$@"
