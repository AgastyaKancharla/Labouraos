cd "$ROOT"; . "$ROOT/steps/refs.env"
source steps/server.sh
if [ ! -f app-$APP_REF.apk ]; then
  for i in $(seq 1 100); do
    RUN=$(gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=phone-app-$APP_REF" --jq '.artifacts[0].workflow_run.id'); [ -n "$RUN" ] && break; sleep 20
  done; echo "app from run $RUN"
  gh run download "$RUN" -R "$GITHUB_REPOSITORY" -n "phone-app-$APP_REF" -D .
fi
ls -l app-*.apk; adb install -r app-$APP_REF.apk
python3 -c "import PIL" 2>/dev/null || pip install -q --break-system-packages pillow
PYTHONPATH=steps python3 -u - <<'P'
from drive import *
fresh(); time.sleep(6); look(); shot('first')
P
tail -30 "$ROOT/server.log"; adb logcat -d -t 400 | grep -iE "ReactNativeJS|AndroidRuntime|FATAL" | tail -20
