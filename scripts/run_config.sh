#!/usr/bin/env bash
# Run one Harbor config over a list of task ids.
#
#   scripts/run_config.sh A      HELDOUT.md
#   scripts/run_config.sh Best   HELDOUT.md
#   scripts/run_config.sh Best   observations/fixtures/tuning-ids.txt
#
# Configs:
#   A     pinned strong model, routing OFF
#   B     pinned cheap model,  routing OFF
#   Best  routing ON
#
# "Routing off" keeps the plugin LOADED and logging, and only stops it deciding:
# it pins one model and never calls setModel. That matters for comparability --
# A and Best then differ in routing alone, not in whether anything was
# instrumented, so a difference in results cannot be blamed on the plugin's
# presence.
#
# Harbor runs on the HOST, never inside our Pi sandbox, and no docker.sock is
# ever mounted into a container (CLAUDE.md #1). Harbor talks to the Docker
# daemon directly and launches task containers itself.
#
# Output goes to runs/<config>/<timestamp>/. Tuning runs must be passed an ids
# file under observations/ or runs/tuning and land in runs/tuning/ instead, so
# they can never be mistaken for held-out results (CLAUDE.md #4).
set -euo pipefail

# Git Bash rewrites absolute paths in command arguments into Windows paths.
# That silently turned --ae COPPERLINE_TRACE_DIR=/harbor-traces into
# C:/Program Files/Git/harbor-traces during the STEP D run, so the plugin wrote
# its trace where nothing was mounted (KNOWN_GAPS G29).
export MSYS_NO_PATHCONV=1

CONFIG="${1:-}"
IDS_FILE="${2:-}"

if [[ -z "$CONFIG" || -z "$IDS_FILE" ]]; then
  echo "usage: $0 <A|B|Best> <ids-file>" >&2
  exit 2
fi
if [[ ! -f "$IDS_FILE" ]]; then
  echo "ERROR: ids file not found: $IDS_FILE" >&2
  exit 2
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) REPO_HOST="$(cygpath -m "${REPO_ROOT}")" ;;
  *)                    REPO_HOST="${REPO_ROOT}" ;;
esac

# Pinned versions. Changing either is a deliberate act, recorded in README.
PI_VERSION="1.8.0"
HARBOR_EXPECTED="0.28.0"

STRONG_MODEL="openrouter/nvidia/nemotron-3-ultra-550b-a55b:free"
CHEAP_MODEL="openrouter/liquid/lfm-3-1.7b:free"
MAX_TURNS="${MAX_TURNS:-20}"

# Tuning runs are quarantined by destination, not by good intentions.
if [[ "$IDS_FILE" == *tuning* || "$IDS_FILE" == observations/* ]]; then
  OUT_DIR="${REPO_ROOT}/runs/tuning/${CONFIG}"
  echo "NOTE: ids file looks like a tuning list; writing to runs/tuning/ so it cannot reach RESULTS.md" >&2
else
  OUT_DIR="${REPO_ROOT}/runs/${CONFIG}"
fi

case "$CONFIG" in
  A)    MODEL="$STRONG_MODEL"; ROUTING="off" ;;
  B)    MODEL="$CHEAP_MODEL";  ROUTING="off" ;;
  Best) MODEL="$STRONG_MODEL"; ROUTING="on"  ;;
  *) echo "ERROR: unknown config '$CONFIG' (expected A, B or Best)" >&2; exit 2 ;;
esac

if [[ ! -f "${REPO_ROOT}/.env" ]]; then
  echo "ERROR: ${REPO_ROOT}/.env not found; Harbor needs OPENROUTER_API_KEY" >&2
  exit 1
fi
set -a; . "${REPO_ROOT}/.env"; set +a

command -v harbor >/dev/null 2>&1 || { echo "ERROR: harbor not on PATH (try: export PATH=\"\$HOME/.local/bin:\$PATH\")" >&2; exit 1; }
ACTUAL_HARBOR="$(harbor --version 2>/dev/null | tail -1 | tr -d '[:space:]')"
if [[ "$ACTUAL_HARBOR" != "$HARBOR_EXPECTED" ]]; then
  echo "WARNING: harbor $ACTUAL_HARBOR, expected $HARBOR_EXPECTED. Results are only comparable within one version." >&2
fi

# The mounted toolchain: Node 22 + Pi + our plugin, built once on the host and
# mounted read-only, so no task container installs anything at run time. See
# observations/E5-harbor-load.md for why (a 360 s install timeout).
VENDOR="${REPO_HOST}/vendor"
TRACE_DIR="${REPO_HOST}/traces/harbor/${CONFIG}"
mkdir -p "${REPO_ROOT}/traces/harbor/${CONFIG}" "${OUT_DIR}"

if [[ ! -d "${REPO_ROOT}/vendor/linux-x64" ]]; then
  echo "ERROR: ${REPO_ROOT}/vendor/linux-x64 missing. Run scripts/build_toolchain.sh first." >&2
  echo "       Harbor's in-container install has a 360 s timeout and fails on this" >&2
  echo "       connection (KNOWN_GAPS G9), so there is no usable fallback." >&2
  exit 1
fi

# Mount layout proven by the STEP D run (observations/E5-harbor-load.md).
# The agent user is root with HOME=/root, taken from Harbor's source
# (environment.default_user is None, so the image default applies) and
# confirmed against Harbor's own task image.
MOUNTS="[{\"type\":\"bind\",\"source\":\"${VENDOR}/linux-x64\",\"target\":\"/opt/copperline\",\"read_only\":true},{\"type\":\"bind\",\"source\":\"${VENDOR}/plugin\",\"target\":\"/root/.pi/agent/extensions/copperline\",\"read_only\":true},{\"type\":\"bind\",\"source\":\"${VENDOR}/nvm/nvm.sh\",\"target\":\"/root/.nvm/nvm.sh\",\"read_only\":true},{\"type\":\"bind\",\"source\":\"${TRACE_DIR}\",\"target\":\"/harbor-traces\"}]"

# No --ak version: the toolchain is mounted, so Harbor installs nothing.
AK=(--ak skip_install=true --ak "max_turns=${MAX_TURNS}")
AE=(--ae "COPPERLINE_TRACE_DIR=/harbor-traces")

# Routing off: plugin loaded, same logging, pinned, never calls setModel.
if [[ "$ROUTING" == "off" ]]; then
  PIN_NAME="strong"; [[ "$CONFIG" == "B" ]] && PIN_NAME="cheap"
  AE+=(--ae "COPPERLINE_ROUTING=off" --ae "COPPERLINE_PIN_MODEL=${PIN_NAME}")
  echo "config ${CONFIG}: routing OFF, pinned to ${PIN_NAME} (${MODEL}); plugin still loaded and logging"
else
  echo "config ${CONFIG}: routing ON, starting on ${MODEL}"
fi

# Read ids, skipping blanks, comments and markdown list markers so the same
# script accepts HELDOUT.md and a plain text list.
mapfile -t IDS < <(sed -E 's/^[-*][[:space:]]*//; s/[[:space:]]+$//' "$IDS_FILE" | grep -vE '^\s*(#|$)' | grep -E '\S')
if [[ ${#IDS[@]} -eq 0 ]]; then
  echo "ERROR: no task ids found in $IDS_FILE" >&2
  exit 2
fi

echo "ids: ${#IDS[@]}   out: ${OUT_DIR}   max_turns: ${MAX_TURNS}"
echo

FAILED=0
for ID in "${IDS[@]}"; do
  echo "=== ${CONFIG} :: ${ID} ==="
  if ! harbor run -t "$ID" -a pi -m "$MODEL" \
      "${AK[@]}" "${AE[@]}" \
      --mounts "$MOUNTS" \
      -o "$OUT_DIR"; then
    echo "FAILED: ${ID}" >&2
    FAILED=$((FAILED + 1))
  fi
done

echo
echo "done: ${#IDS[@]} task(s), ${FAILED} failed to run"
echo "count requests with: python3 scripts/count_requests.py 'traces/harbor/${CONFIG}/*.jsonl'"
exit $(( FAILED > 0 ? 1 : 0 ))
