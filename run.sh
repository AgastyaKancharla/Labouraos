. "$ROOT/steps/env.sh"
( app; npx eslint . --max-warnings=0 2>&1 | tail -30; npx tsc --noEmit 2>&1 | head -80; NODE_ENV=test npx jest --ci 2>&1 | grep -vE "^\s+at |^PASS|console\.|^\s*$" | tail -700 ) > "$OUT/app.txt" 2>&1 &
( server; psql postgresql://postgres:postgres@localhost:5432/laboura_test -qc 'drop schema public cascade; create schema public;'; npx prisma migrate deploy | tail -2; npx prisma generate > /dev/null; npx tsc --noEmit -p tsconfig.json 2>&1 | head -30; npx jest --runInBand src/modules/app-meeting src/common/otp src/modules/vacancy/matching src/modules/customer-app src/common/banned src/modules/customer-account src/jobs src/modules/finance src/modules/interview src/modules/legal src/modules/consent src/modules/job-seeker src/modules/business src/modules/payment 2>&1 | grep -vE "^\s+at |WARN|LOG" | tail -300 ) > "$OUT/server.txt" 2>&1
tail -8 "$OUT/server.txt"
wait; tail -5 "$OUT/app.txt"
