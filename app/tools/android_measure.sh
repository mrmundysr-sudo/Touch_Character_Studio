#!/usr/bin/env bash
# Samples whole-browser memory, temperature and thermal state of a USB-connected Android device while you run the
# app's "Standard test".  Writes CSV (+ a one-line device summary) so the numbers come from the OS, not from the page.
#   ./android_measure.sh [package=com.android.chrome] [seconds=600] [out=android_measure.csv]
# Needs: adb in PATH, USB debugging on, device authorised.  NOT yet run on a physical device by the author:
# if a line of the output looks wrong on your phone, please report it (docs/DEVICE_TESTING.md).
set -u
PKG="${1:-com.android.chrome}"; SECS="${2:-600}"; OUT="${3:-android_measure.csv}"
adb get-state >/dev/null 2>&1 || { echo "No device found: enable USB debugging and run 'adb devices'." >&2; exit 1; }
g() { adb shell getprop "$1" | tr -d '\r'; }
echo "# model=$(g ro.product.model) android=$(g ro.build.version.release) sdk=$(g ro.build.version.sdk) soc=$(g ro.soc.model) hw=$(g ro.hardware) ram_kb=$(adb shell grep MemTotal /proc/meminfo | tr -s ' ' | cut -d' ' -f2) package=$PKG" | tee "$OUT"
echo "t_s,total_pss_mb,proc_count,battery_temp_c,thermal_status" | tee -a "$OUT"
t0=$(date +%s)
while :; do
  now=$(date +%s); el=$((now - t0)); [ "$el" -gt "$SECS" ] && break
  # 'Total PSS by process' lists every process of the package (browser, renderer, GPU, sandboxed WASM host)
  read -r pss n <<<"$(adb shell dumpsys meminfo 2>/dev/null | tr -d '\r' | awk -v p="$PKG" '/Total PSS by process/{s=1;next} /Total PSS by OOM/{s=0} s && index($0,p){gsub(/,/,"",$1); sub(/K:/,"",$1); t+=$1; c++} END{printf "%d %d", t/1024, c}')"
  bt=$(adb shell dumpsys battery 2>/dev/null | tr -d '\r' | awk '/temperature/{printf "%.1f", $2/10}')
  th=$(adb shell dumpsys thermalservice 2>/dev/null | tr -d '\r' | awk '/Thermal Status:/{print $3; exit}')
  echo "$el,${pss:-},${n:-},${bt:-},${th:-}" | tee -a "$OUT"
  sleep 1
done
echo "peak total PSS (MB): $(awk -F, 'NR>2 && $2+0>m{m=$2+0} END{print m}' "$OUT")  -> $OUT"
