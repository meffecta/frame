#!/usr/bin/env bash
# Run wrangler with credentials from .env. Accepts CLOUDFLARE_API_TOKEN or
# CLOUDFLARE_API_TOKEN_AGENT (and optionally CLOUDFLARE_ACCOUNT_ID).
#   pnpm cf whoami | pnpm cf deploy | pnpm cf secret put FRAME_PASSWORD | pnpm cf tail
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi
if [[ -z "${CLOUDFLARE_API_TOKEN:-}" && -n "${CLOUDFLARE_API_TOKEN_AGENT:-}" ]]; then
  export CLOUDFLARE_API_TOKEN="$CLOUDFLARE_API_TOKEN_AGENT"
fi
unset CLOUDFLARE_API_TOKEN_AGENT
exec pnpm exec wrangler "$@"
