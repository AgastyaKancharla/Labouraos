#!/usr/bin/env bash
# Starts the made-up server and the virtual phone, then does what the branch test/virtual-phone-steps says, one push at a time.
set -uo pipefail
ROOT=$PWD; export ROOT
exec 3>&1
cd "$ROOT/server"
(npm ci --no-audit --no-fund && npx prisma generate && npm run build:api) > "$ROOT/server-build.log" 2>&1 &
BUILD=$!
export ANDROID_AVD_HOME=$HOME/.android/avd; mkdir -p "$ANDROID_AVD_HOME"
SDK=$ANDROID_HOME/cmdline-tools/latest/bin
IMG="system-images;android-34;google_apis;x86_64"
"$SDK/sdkmanager" --install emulator platform-tools "$IMG" < /dev/null | tail -3
export PATH=$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH
echo no | "$SDK/avdmanager" create avd -n p -k "$IMG" -d pixel_6 --force
printf 'hw.ramSize=4096\nhw.camera.back=emulated\nhw.camera.front=emulated\nhw.keyboard=yes\ndisk.dataPartition.size=6G\n' >> "$ANDROID_AVD_HOME/p.avd/config.ini"
nohup emulator -avd p -no-window -gpu swiftshader_indirect -no-audio -no-boot-anim -no-snapshot -accel on > "$ROOT/emulator.log" 2>&1 &
adb wait-for-device; for i in $(seq 1 90); do [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break; sleep 2; done
echo "phone started: $(adb shell getprop ro.build.version.release)"
for s in window_animation_scale transition_animation_scale animator_duration_scale; do adb shell settings put global $s 0; done
adb shell settings put secure show_ime_with_hard_keyboard 0
wait $BUILD; echo "server build: $?"; tail -5 "$ROOT/server-build.log"
cd "$ROOT"; git config --global user.name "virtual phone"; git config --global user.email "virtual-phone@users.noreply.github.com"
git clone -q --depth 1 -b test/virtual-phone-steps "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}" steps
mkdir -p results && cd results && git init -q -b "phone-results/${GITHUB_RUN_ID}" && git remote add origin "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}"
cd "$ROOT"; DONE=""
while true; do
  git -C steps fetch -q --depth 1 origin test/virtual-phone-steps && git -C steps reset -q --hard FETCH_HEAD
  NOW=$(git -C steps rev-parse HEAD)
  if [ "$NOW" != "$DONE" ]; then
    DONE=$NOW; export OUT="$ROOT/results/$(date -u +%H%M%S)-${NOW:0:7}"; mkdir -p "$OUT"
    echo "== steps ${NOW:0:7}"
    timeout 2400 bash steps/run.sh > "$OUT/log.txt" 2>&1; echo "exit $?" >> "$OUT/log.txt"
    tail -40 "$OUT/log.txt"
    (cd results && git add -A && git commit -qm "steps ${NOW:0:7}" && git push -q origin HEAD)
    [ -f steps/STOP ] && exit 0
  fi
  sleep 4
done
