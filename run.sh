cd "$ROOT"; . "$ROOT/steps/refs.env"; A="APP_$PHONE"; APP_REF=${!A:-$APP_REF}; S="SERVER_$PHONE"; SERVER_REF=${!S:-$SERVER_REF}
if [ "$(git -C server rev-parse HEAD)" != "$SERVER_REF" ]; then
  (cd server && git fetch -q --depth 1 "https://github.com/$GITHUB_REPOSITORY" "$SERVER_REF" && git reset -q --hard FETCH_HEAD && npm ci --no-audit --no-fund && npx prisma generate && npm run build:api) > server-build.log 2>&1; echo "server now $(git -C server rev-parse --short HEAD): $?"
fi
K="KEEP_$PHONE"; [ -n "${!K:-}" ] && source steps/server.sh keep || source steps/server.sh
export PATH=$ANDROID_HOME/platform-tools:$PATH; rm -rf emu-old; [ -f swangle2 ] && [ "$(timeout 15 adb shell echo ok 2>/dev/null | tr -d '\r')" = ok ] || { bash steps/phone.sh; touch swangle2; }
if [ ! -f app-$APP_REF.apk ]; then
  for i in $(seq 1 100); do
    RUN=$(gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=phone-app-$APP_REF" --jq '.artifacts[0].workflow_run.id'); [ -n "$RUN" ] && break; sleep 20
  done; echo "app from run $RUN"
  gh run download "$RUN" -R "$GITHUB_REPOSITORY" -n "phone-app-$APP_REF" -D .
fi
ls -l app-*.apk; adb install -r app-$APP_REF.apk || (adb uninstall com.laboura.app; adb install app-$APP_REF.apk)
python3 -c "import PIL, uiautomator2" 2>/dev/null || pip install -q --break-system-packages pillow uiautomator2
adb shell wm size reset; adb shell wm density reset
rm -f "$ROOT/buttons.json"  # what an earlier run pressed does not count for this one
V=PART_$PHONE; PYTHONPATH=steps python3 -u steps/part_${!V:-$PHONE}.py
grep -vE " (200|201|204|304) " "$ROOT/server.log" | tail -30; adb logcat -d -t 600 | grep -iE "ReactNativeJS|AndroidRuntime|FATAL" | tail -20
