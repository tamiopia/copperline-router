# Known gaps

Every limitation we know of, added in the same commit as the change that
created it (CLAUDE.md "definition of done"). An undisclosed gap caps rubric
rows at 3, so err towards listing.

## Open from Phase 0

| # | Gap | Why it matters | Status |
|---|---|---|---|
| G1 | Harbor version not yet pinned. Host `pip index` could not reach PyPI (SSL cert verification failure); Harbor will be installed and pinned inside the container in Phase 2. | Req 9 needs a pinned Harbor version. | open |
| G2 | Non-interactive model listing was unconfirmed. | Phase 0 exit check and scripted model checks. | **closed** — `pi --list-models [search]` exists in Pi 1.8.0 (`observations/pi-cli-help.txt`). The providers doc was simply incomplete. |
| G3 | Base image tag was floating. | Reproducibility of the final runs. | **closed** — base is now pinned by digest: `node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb` (Node v22.23.5). The `apt-get` layer is still unpinned, so the image is reproducible at the Node/Pi level but not down to individual Debian package versions. |
| G4 | Whether `pi.setModel` mid-run applies at the next LLM call is untested (experiment E4, Phase 1). If it does not, per-call routing is impossible and routing must happen at turn or sub-task boundaries. | Req 4; whole design. | open |
| G5 | Whether the chosen free models report prompt-cache fields at all is untested (E1, Phase 1). If they do not, switch pricing cannot be validated against reported usage on the free tier. | Req 3; "Switch economics" rubric row. | open |
| G6 | **Every** free OpenRouter model prices at `0 / 0` (all 11 tool-capable ones; `observations/E0-openrouter-free-models.json`). The DESIGN requirement of a `>= 3x` price ratio between tiers is arithmetically impossible on the free tier, and a measured "cost saved" of $0 vs $0 is meaningless. | Phase 3 tiering; Req 3; "Switch economics" and "Results integrity" rubric rows. | open — free tier can validate *plumbing* (does a switch happen, is it traced, does setModel apply) but not *economics*. Any cost figure in RESULTS.md needs paid models, or must be labelled an estimate from a published price table in policy.yaml. |
| G7 | Only 2 of the 11 free tool-capable models accept `reasoning_effort` (`nvidia/nemotron-3-ultra-550b-a55b:free`, `particle-ai/particle-1:free`). | The engine suggests a *(model, effort)* pair; effort routing is untestable on free models outside those two. | open |
| G8 | Free models are served from upstream **shared** pools and 429 independently of our own quota. Measured 2026-12-08 over 11 requests: `google/gemma-4-31b-it:free` 2/2 failures (persistent, dropped from the pool), `particle-ai/particle-1:free` 2/4 (intermittent, `admission_queue_timeout`, `Retry-After: 1`, succeeded on retry), nvidia and liquid 0 failures. All carried `limit_source: upstream_provider_shared_pool`. | A model can vanish mid-run through no fault of the router. Direct risk to the Phase 7 held-out runs. | open — mitigations owed: (a) the trace record must distinguish a provider 429 from a router decision so FAILURES.md cannot misattribute it, (b) held-out runs need a retry policy with the retry count traced so it is not mistaken for a switch. |
