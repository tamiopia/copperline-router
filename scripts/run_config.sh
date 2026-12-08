#!/usr/bin/env bash
# Run one Harbor config over a list of task ids.
#
#   scripts/run_config.sh A      HELDOUT.md
#   scripts/run_config.sh Best   HELDOUT.md
#   scripts/run_config.sh Best   observations/fixtures/tuning-ids.txt
#
# Configs:
#   A     pinned strong model, routing OFF  (--no-extensions)
#   B     pinned cheap model,  routing OFF  (--no-extensions)
#   Best  routing ON, our extension loaded
#
# Harbor runs on the HOST, never inside our Pi sandbox, and no docker.sock is
# ever mounted into a container (CLAUDE.md #1). Harbor talks to the Docker
# daemon directly and launches task containers itself.
#
# Output goes to runs/<config>/<timestamp>/. Tuning runs must be passed an ids
# file under observations/ or runs/tuning and land in runs/tuning/ instead, so
# they can never be mistaken for held-out results (CLAUDE.md #4).
set -euo pipefail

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
TOOLCHAIN="${REPO_HOST}/vendor/linux-x64"
TRACE_DIR="${REPO_HOST}/traces/harbor/${CONFIG}"
mkdir -p "${REPO_ROOT}/traces/harbor/${CONFIG}" "${OUT_DIR}"

MOUNTS="[{\"type\":\"bind\",\"source\":\"${TOOLCHAIN}\",\"target\":\"/opt/copperline\",\"read_only\":true},{\"type\":\"bind\",\"source\":\"${TRACE_DIR}\",\"target\":\"/harbor-traces\"}]"

AK=(--ak "version=${PI_VERSION}" --ak "max_turns=${MAX_TURNS}")
AE=(--ae "COPPERLINE_TRACE_DIR=/harbor-traces")
if [[ -d "${REPO_ROOT}/vendor/linux-x64" ]]; then
  AK+=(--ak skip_install=true)
  AE+=(--ae "PATH=/opt/copperline/bin:/usr/local/bin:/usr/bin:/bin")
else
  echo "WARNING: ${REPO_ROOT}/vendor/linux-x64 missing; falling back to Harbor's in-container install," >&2
  echo "         which has a 360 s timeout and has failed on this connection (KNOWN_GAPS G9)." >&2
fi

# Config A and B pin one model and disable every extension, so "routing off"
# means the plugin is not loaded at all rather than loaded-but-idle. That keeps
# the control genuinely uninstrumented.
if [[ "$ROUTING" == "off" ]]; then
  AE+=(--ae "PI_EXTRA_ARGS=--no-extensions")
  echo "config ${CONFIG}: routing OFF, pinned to ${MODEL}"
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
