. "$ROOT/steps/env.sh"
( app; npx eslint . --max-warnings=0 2>&1 | tail -30; npx tsc --noEmit 2>&1 | head -80; NODE_ENV=test npx jest --ci 2>&1 | grep -vE "^\s+at |^PASS|console\.|^\s*$" | tail -700 ) > "$OUT/app.txt" 2>&1 &
echo skipped > "$OUT/server.txt"
tail -8 "$OUT/server.txt"
wait; tail -5 "$OUT/app.txt"
