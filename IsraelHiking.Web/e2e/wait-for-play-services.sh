#!/bin/bash
# Waits for Play Services on a freshly booted emulator to restart itself once it loaded the config of its modules, which
# kills every app that uses one of its providers - mapeak included - and then to stay up for a minute. Gives up after
# five minutes, so that an emulator on which it never restarts only costs the wait.

pid=""
since=$SECONDS
for _ in $(seq 1 300); do
  current=$(adb shell pidof com.google.android.gms.persistent)
  if [ "$current" != "$pid" ]; then
    pid=$current
    since=$SECONDS
  fi
  if [ -n "$pid" ] && [ $((SECONDS - since)) -ge 60 ] && adb logcat -d | grep -q "ChimeraModuleLdr: Module config changed, forcing restart"; then
    echo "Play Services restarted and has been up for a minute"
    exit 0
  fi
  sleep 1
done
echo "Play Services did not settle within five minutes"
