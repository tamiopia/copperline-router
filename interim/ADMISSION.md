# ADMISSION — template (owner fills after Import & check)

Record of what the Sim Hours authoring tool accepted, rejected, and why. Filled
by running Import & check, not by prediction — leave every result as `pending`
until the tool has actually been run.

Gate to keep in view: **fewer than 3 admitted caps every rubric row at 3.** Five
are drafted (I1, I2, I3, I5, I6) with two spares (I4, I7), which leaves room for
two rejections before the gate bites.

## Run log

```
## Attempt <n> — <date/time>

Tool version / URL:
World file(s) submitted:
Incidents submitted:

RESULT
  admitted:
  rejected:
  warnings:

FOR EACH REJECTION
  incident:
  message (verbatim):
  what it actually objected to:
  change made:
  re-submitted as attempt:
```

## Status

| Incident | Submitted? | Admitted? | Notes |
|---|---|---|---|
| I1 receipt names a model the bill does not | pending | pending | |
| I2 switches drop to zero | pending | pending | |
| I3 cache hit rate collapses | pending | pending | weakest evidence: doc-based, not reproduced |
| I5 warm sessions go cold on CI | pending | pending | correct behaviour, surprising cost — check the tool accepts a non-defect |
| I6 step-up for the wrong reason | pending | pending | my pick for I6; confirm this is what you wanted |
| I4 effort change invalidates cache (spare) | not submitted | — | hold back unless one above is rejected |
| I7 dead model forever (spare) | not submitted | — | hold back; strongest spare, has first-hand evidence |

## Things to watch for in Import & check

Anticipated, not observed — the tool has not been run yet, so these are places
I would expect friction rather than known failures:

1. **I5 is not a defect.** The router behaves correctly; the incident is that
   the cost signature surprises people. If the format expects a root cause that
   is somebody's mistake, I5 may need rewording toward "the plugin's cost
   estimate is right and the dashboard reading is wrong", or swapping for I7.
2. **I3 has no first-hand evidence.** If admission requires a cited observation
   per mechanism, I3 can cite only documentation plus our own policy rule. I7
   is the natural swap, since it has a real trace behind it.
3. **I1 and I2 are both "the router lied about itself"**, and a checker looking
   for distinct root causes might read them as one family. They are genuinely
   different — one is state divergence, the other is a counting filter — but
   that difference may need stating in the sealed half rather than implied.
4. **Decoys must be ruled out by evidence available in the public half.** Each
   drafted decoy is ruled out by a trace field; confirm the public half
   actually mentions that field existing, or the decoy is unfalsifiable from
   the information given.
5. Incident count vs scenario count: the brief for this repo talks about
   scenarios, the authoring tool may use different vocabulary. Map the names
   before submitting rather than during.

## After admission

Once results are in, update:

- this file with the verbatim messages
- `interim/INCIDENTS.md` if any sealed half had to change
- `PREDICTIONS.md` if an incident was rejected or swapped, since a prediction
  about an unadmitted incident cannot be scored
- `KNOWN_GAPS.md` if admission revealed a gap in our evidence
