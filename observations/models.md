# Model pool — owner-chosen

Phase 0 requires **2 free models from different vendors that both support tool
calling** (Pi needs tool calling to act as a coding agent at all).

Fill this in from the live `/model` list inside the container, not from memory:

    docker/run.sh pi --help     # find the non-interactive list flag first
    docker/run.sh pi            # then /model

| Role | Model id (`provider/model`) | Vendor | Tool calling? | Context | Price in / out | Verified how |
|---|---|---|---|---|---|---|
| strong | missing | missing | missing | missing | missing | missing |
| cheap | missing | missing | missing | missing | missing | missing |

Phase 3 needs a **price ratio ≥ 3×** between tiers. Record the ratio once the
prices above are real numbers; do not estimate it.

## Notes

- Free-tier limits (REFERENCES.md, gateway free-tier limits): 20 req/min; 50/day
  under 10 credits purchased, 1,000/day at >= 10 credits. Phase 1 is budgeted at
  <= 40 requests for this reason.
- If a chosen model turns out not to report cache fields, that is an E1 finding,
  not a reason to swap it silently — record it in `E1-cache-reporting.md`.
