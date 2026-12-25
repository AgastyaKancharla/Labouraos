# Starts the virtual phone again when it stopped answering.
[ -d "$ROOT/emu-old/emulator" ] && EMU="$ROOT/emu-old/emulator/emulator"; EMU=${EMU:-$ANDROID_HOME/emulator/emulator}
export ANDROID_AVD_HOME=$HOME/.android/avd PATH=$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH
echo "phone stopped answering; its last words:"; tail -5 "$ROOT/emulator.log"; pgrep -fa qemu-system | cut -c1-80 | head -3; sudo dmesg | tail -8; free -m | sed -n 2p; uptime
pkill -9 -f qemu-system; pkill -9 -f "emulator/emulator"; sleep 2; adb kill-server; rm -f "$ANDROID_AVD_HOME"/p.avd/*.lock
nohup setsid "$EMU" -avd p -no-window -gpu ${GPU:-swangle_indirect} -no-audio -no-boot-anim -no-snapshot -accel on -feature -Vulkan -cores 3 -memory 3072 > "$ROOT/emulator.log" 2>&1 &
timeout 100 adb wait-for-device; for i in $(seq 1 60); do [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break; sleep 2; done
for s in window_animation_scale transition_animation_scale animator_duration_scale; do adb shell settings put global $s 0; done
adb shell settings put secure show_ime_with_hard_keyboard 1; adb shell settings put secure stylus_handwriting_enabled 0; echo "phone up again: $(adb get-state)"; adb root; adb wait-for-device; adb shell setprop debug.hwui.renderer skiagl; adb shell setprop debug.renderengine.backend skiaglthreaded
