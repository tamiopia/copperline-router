# Request ledger — free-tier spend

Free tier: 20 req/min, 50/day under 10 credits purchased (REFERENCES.md,
gateway free-tier limits). Counted by hand from the commands actually run; a
429 still counts as a request.

## 2026-12-08

| Phase | Experiment | Requests | Of which 429 | Note |
|---|---|---|---|---|
| 0 | model verification | 11 | 4 | 4 models probed + tool-call checks; gemma dropped |
| 1 | E6 shared-pool 429s | 0 | — | written from Phase 0 evidence, no new calls |
| 1 | E1 cache reporting | 4 | 2 | 2 on nvidia (both 200), 2 lost to particle 429 |
| 1 | E4 setModel timing | 6 | 0 | run 1 = 2 calls, run 2 = 4 calls |
| 1 | E2 / E3 | 0 | — | not run; gated on E1 showing cache fields |
| **total** | | **21** | **6** | of 50/day |

Costing nothing: `pi auth check`, `pi --list-models`, and the
`/api/v1/models` catalog fetch.

Phase 1 budget set by the owner was 30 requests; **10 spent, 20 remaining**.
