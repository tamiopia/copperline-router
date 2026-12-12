#!/usr/bin/env bash
# Re-run the 6 runs that did not finish: 4 hit Docker before it was ready,
# 2 were terminated by the earlier stop. No time cap; waits for all of them.
set -uo pipefail
export PATH="$HOME/.local/bin:$PATH"
export PYTHONUTF8=1
cd "$(dirname "${BASH_SOURCE[0]}")/.."

OUT=runs/rebench-0.24.0
mkdir -p "$OUT" /tmp/rb3

JOBS=(
  "pyinfra|A|swe-rebench/pyinfra-dev__pyinfra-1679_interface"
  "pyinfra|B|swe-rebench/pyinfra-dev__pyinfra-1679_interface"
  "pyinfra|Best|swe-rebench/pyinfra-dev__pyinfra-1679_interface"
  "ytmusic|A|swe-rebench/sigma67__ytmusicapi-909_interface"
  "fusesoc|B|swe-rebench/olofk__fusesoc-776_interface"
  "fusesoc|Best|swe-rebench/olofk__fusesoc-776_interface"
)

for job in "${JOBS[@]}"; do
  name="${job%%|*}"; rest="${job#*|}"; cfg="${rest%%|*}"; id="${rest##*|}"
  printf '%s\n' "$id" > "/tmp/rb3/$name-$cfg.txt"
  ls -d "runs/$cfg"/*/ 2>/dev/null > "/tmp/rb3/before-$name-$cfg.txt" || true
done

pids=()
n=0
for job in "${JOBS[@]}"; do
  name="${job%%|*}"; rest="${job#*|}"; cfg="${rest%%|*}"
  n=$((n+1))
  ( sleep $((n*4)); MAX_TURNS=50 scripts/run_config.sh "$cfg" "/tmp/rb3/$name-$cfg.txt" > "/tmp/rb3/$name-$cfg.log" 2>&1 ) &
  pids+=($!)
done
echo "launched 6 runs at $(date +%H:%M)"

for p in "${pids[@]}"; do wait "$p"; done
echo "all 6 finished at $(date +%H:%M)"

for job in "${JOBS[@]}"; do
  name="${job%%|*}"; rest="${job#*|}"; cfg="${rest%%|*}"
  newdir=""
  for d in $(ls -d "runs/$cfg"/*/ 2>/dev/null); do
    if ! grep -qxF "$d" "/tmp/rb3/before-$name-$cfg.txt" 2>/dev/null; then newdir="$d"; fi
  done
  if [ -n "$newdir" ]; then
    mkdir -p "$OUT/$cfg/$name"
    mv "$newdir" "$OUT/$cfg/$name/"
    echo "saved $cfg/$name <- $newdir"
  else
    echo "MISSING output for $cfg/$name"
  fi
done
echo "DONE at $(date +%H:%M)"
