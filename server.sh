# Starts (or restarts) the made-up server with an empty database.
export SERVER_DIR=$ROOT/server NODE_ENV=development LABOURA_SETUP=test PROCESS_ROLE=web PORT=3000
export DATABASE_URL="postgresql://postgres:postgres@localhost:5432/laboura_phone?schema=public"; export DIRECT_URL=$DATABASE_URL
export JWT_SECRET=phone_jwt_secret_testing_only_32_characters_minimum LOGIN_CODE_SECRET=phone_login_code_secret_testing_only_32_characters CALL_ROUTING_KEY=phone_call_routing_key_testing_only_32_characters
export PAYOUT_ACCOUNT_KEY=phone_payout_account_key_testing_only_32_chars PERMANENT_BAN_HASH_KEY=phone_permanent_ban_hash_key_testing_only_32 STAFF_BOOTSTRAP_SECRET=phone_bootstrap_secret_testing_only_32_characters
export BANK_FEED_WEBHOOK_SECRET=phone_bank_feed_webhook_secret_32_characters PAYMENT_WEBHOOK_SECRET=phone_payment_webhook_secret_32_characters PAYOUT_WEBHOOK_SECRET=phone_payout_webhook_secret_32_characters
export TELEPHONY_WEBHOOK_SECRET=phone_telephony_webhook_secret_32_characters MESSAGE_WEBHOOK_SECRET=phone_message_webhook_secret_32_characters
export REDIS_HOST=localhost REDIS_PORT=6379 PUBLIC_APP_URL=http://10.0.2.2:3000 CUSTOMER_OTP_TEST_MODE=on CUSTOMER_SIGNIN_MODE=pin
export COMPANY_UPI_VPA=madeup@upi COMPANY_UPI_PAYEE_NAME="Made Up Payee" SUPPORT_PHONE=08048318000 SUPPORT_EMAIL=hello@laboura.com CUSTOMER_REFERRAL_LEADS=on
# The live server's own public settings that change how pages behave (deploy/lightsail/settings.live.env).
export NO_CODE_PROOF=on NO_CODE_GATES= NUMBER_CHECK=off BUSINESS_QUICK_ONBOARDING=on
pkill -f office.js; sleep 1
cd "$SERVER_DIR"
if [ "${1:-}" != keep ]; then
  psql "$( echo "$DATABASE_URL" | sed 's/?schema.*//')" -qc 'drop schema public cascade; create schema public;' 2>/dev/null && npx prisma migrate deploy | tail -1
  npx ts-node prisma/seed.ts | tail -2
fi
nohup node "$ROOT/steps/office.js" > "$ROOT/server.log" 2>&1 &
for i in $(seq 1 60); do grep -q "OFFICE READY\|OFFICE FAILED" "$ROOT/server.log" && break; sleep 1; done
grep "OFFICE" "$ROOT/server.log" || tail -30 "$ROOT/server.log"
W="SWITCHES_$PHONE"; for s in ${!W-app_jobs_and_people app_interviews app_upi_payment app_signup_code}; do curl -s "localhost:4000/switch?key=$s&value=on"; done; echo
curl -s localhost:3000/customer-api/v1/config; echo
cd "$ROOT"
