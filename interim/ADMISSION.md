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
| I1 receipt names a model the bill does not | pending | pending | observed |
| I2 switches drop to zero | pending | pending | observed |
| I5 the reported cost picture is wrong | pending | pending | observed mechanism; reporting-integrity failure, not a routing failure |
| I6 step-up for the wrong reason | pending | pending | observed |
| I7 router sits on a dead model | pending | pending | observed; decisive evidence is an absence |
| S1 warm-return mispricing (spare 1) | not submitted | - | **measured** (E2/G20); use first if one above is rejected |
| S2 front-of-request edit (spare 2) | not submitted | - | documentation only |
| S3 effort change (spare 3) | not submitted | - | documentation only |

All five admitted incidents rest on measurements in `observations/`, so the
admitted set needs no claim we have not made ourselves. The first spare is also
measured; only the second and third are documentation-based.

## Things to watch for in Import & check

Anticipated, not observed -- the tool has not been run yet.

1. **I5 root cause is not a mistake by a person.** The router is correct and
   the summary is wrong, so if the format expects a culprit, frame it as "the
   receipt aggregation applies the wrong cache multiplier", which is a defect
   in our code and should satisfy it.
2. **I7 decoy is ruled out by an absence.** If admission requires the public
   half to contain enough to falsify the decoy, check the public half mentions
   `/route` showing serene `hold:` decisions -- that is what makes "nothing was
   attempted" discoverable.
3. **I1 and I2 are both "the router misreported itself"**, and a checker
   looking for distinct root causes might read them as one family. They differ
   -- state divergence vs a counting filter -- but that may need stating in the
   sealed half rather than implied.
4. **I1, I2, I6 and I7 all surfaced across two runs.** If admission prefers
   independent incidents, be ready to say why they are independent: different
   root cause in a different file each time, and fixing any one would not have
   prevented the others.
5. Vocabulary: this repo says "incident", the authoring tool may say
   "scenario". Map the names before submitting, not during.

## After admission

Once results are in, update:

- this file with the verbatim messages
- `interim/INCIDENTS.md` if any sealed half had to change
- `PREDICTIONS.md` if an incident was rejected or swapped, since a prediction
  about an unadmitted incident cannot be scored
- `KNOWN_GAPS.md` if admission revealed a gap in our evidence
