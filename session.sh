#!/usr/bin/env bash
# Does what the branch test/bench-steps says, one push at a time, and pushes the log.
set -uo pipefail
ROOT=$PWD; export ROOT
git config --global user.name "test bench"; git config --global user.email "test-bench@users.noreply.github.com"
U="https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}"
git clone -q --depth 1 -b test/bench-steps "$U" steps
(git clone -q --depth 1 -b redesign/app-v2 "$U" app && cd app/customer && npm ci --include=dev --no-audit --no-fund) > app.log 2>&1 &
(git clone -q --depth 1 -b feat/app-match-payments "$U" server && cd server && npm ci --no-audit --no-fund && npx prisma generate) > server.log 2>&1 &
wait
mkdir -p results && cd results && git init -q -b "bench-results/${GITHUB_RUN_ID}" && git remote add origin "$U"; cd "$ROOT"; DONE=""
while true; do
  git -C steps fetch -q --depth 1 origin test/bench-steps && git -C steps reset -q --hard FETCH_HEAD
  NOW=$(git -C steps rev-parse HEAD)
  if [ "$NOW" != "$DONE" ]; then
    DONE=$NOW; export OUT="$ROOT/results"; echo "== ${NOW:0:7}"
    timeout 2400 bash steps/run.sh > "$OUT/log.txt" 2>&1; echo "exit $? for ${NOW:0:7}" >> "$OUT/log.txt"; tail -20 "$OUT/log.txt"
    (cd results && git add -A && git commit -qm "${NOW:0:7}" && git push -q origin HEAD)
    [ -f steps/STOP ] && exit 0
  fi
  sleep 3
done
