#!/bin/sh
set -eu
export CHAT_SINGLE_ORIGIN=1
export VITE_API_ORIGIN=/api
export VITE_PUSHER_KEY="${PUSHER_APP_KEY:-${VITE_PUSHER_KEY:-}}"
export VITE_PUSHER_CLUSTER="${PUSHER_APP_CLUSTER:-${VITE_PUSHER_CLUSTER:-}}"
bun run b
node scripts/vercel-output.mjs
