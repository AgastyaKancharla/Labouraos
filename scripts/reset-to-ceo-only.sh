#!/bin/sh
# One-off reset: wipes every staff login except one, and every job seeker, business, referral,
# call, payment and customer-app account (src/scripts/reset-to-ceo-only.ts).
# Run from the Render shell of the web service:
#   npm run reset:to-ceo -- --keep-staff CEO-00001            (check only)
#   npm run reset:to-ceo -- --keep-staff CEO-00001 --delete    (deletes; cannot be undone)
set -e
cd "$(dirname "$0")/.."
if [ ! -f dist/scripts/reset-to-ceo-only.js ]; then
  echo "dist/scripts/reset-to-ceo-only.js is missing: run this on the deployed web service (or after npm run build:api)." >&2
  exit 1
fi
exec node dist/scripts/reset-to-ceo-only.js "$@"
