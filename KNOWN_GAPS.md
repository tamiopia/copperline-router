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
