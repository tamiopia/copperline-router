#!/usr/bin/env bash
# Finish the re-bench: the 3 missing tasks, 3 configs each, all at once.
# Staggered starts so each Harbor job gets its own timestamp folder.
set -uo pipefail
export PATH="$HOME/.local/bin:$PATH"
export PYTHONUTF8=1
cd "$(dirname "${BASH_SOURCE[0]}")/.."

OUT=runs/rebench-0.24.0
mkdir -p "$OUT" /tmp/rb2

TASKS=(
  "pyinfra|swe-rebench/pyinfra-dev__pyinfra-1679_interface"
  "ytmusic|swe-rebench/sigma67__ytmusicapi-909_interface"
  "fusesoc|swe-rebench/olofk__fusesoc-776_interface"
)
CONFIGS=(A B Best)

for entry in "${TASKS[@]}"; do
  name="${entry%%|*}"; id="${entry##*|}"
  printf '%s\n' "$id" > "/tmp/rb2/$name.txt"
  for cfg in "${CONFIGS[@]}"; do
    ls -d "runs/$cfg"/*/ 2>/dev/null > "/tmp/rb2/before-$name-$cfg.txt" || true
  done
done

pids=()
n=0
for entry in "${TASKS[@]}"; do
  name="${entry%%|*}"
  for cfg in "${CONFIGS[@]}"; do
    n=$((n+1))
    ( sleep $((n*3)); MAX_TURNS=50 scripts/run_config.sh "$cfg" "/tmp/rb2/$name.txt" > "/tmp/rb2/$name-$cfg.log" 2>&1 ) &
    pids+=($!)
  done
done
echo "launched 9 runs at $(date +%H:%M)"

deadline=$(( $(date +%s) + 780 ))
while [ "$(date +%s)" -lt "$deadline" ]; do
  alive=0
  for p in "${pids[@]}"; do kill -0 "$p" 2>/dev/null && alive=$((alive+1)); done
  [ "$alive" -eq 0 ] && break
  sleep 15
done
echo "wait loop ended at $(date +%H:%M); still alive: $alive"

for p in $(ps -ef | grep "[h]arbor" | awk '{print $2}'); do echo "stopping harbor $p"; kill -TERM "$p" 2>/dev/null; done
sleep 10

for entry in "${TASKS[@]}"; do
  name="${entry%%|*}"
  for cfg in "${CONFIGS[@]}"; do
    newdir=""
    for d in $(ls -d "runs/$cfg"/*/ 2>/dev/null); do
      if ! grep -qxF "$d" "/tmp/rb2/before-$name-$cfg.txt" 2>/dev/null; then newdir="$d"; fi
    done
    if [ -n "$newdir" ]; then
      mkdir -p "$OUT/$cfg/$name"
      mv "$newdir" "$OUT/$cfg/$name/"
      echo "saved $cfg/$name <- $newdir"
    else
      echo "MISSING output for $cfg/$name"
    fi
  done
done
echo "DONE at $(date +%H:%M)"
