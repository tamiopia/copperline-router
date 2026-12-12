# E9 — Jev works from Docker (2026-12-11)

One Jev call test from inside Docker (image `copperline-pi:1.8.0`, owner ran
this in PowerShell on the host). Script: `scripts/test_jev.ts`.
Key present, not printed (73 chars).

Endpoint: `POST https://openrouter.ai/api/alpha/decisions`
Model: `typesafe/jev-1.14`

## Output (verbatim, owner-pasted)

```
OPENROUTER_API_KEY present (73 chars).
One Jev call test. Endpoint: https://openrouter.ai/api/alpha/decisions  Model: typesafe/jev-1.14
Policy engines.hosted: enabled=false mode=shadow model=typesafe/jev-1.14

CASE: Fix a typo in a comment in README.md
  OK latency=3057ms sensitive=0.020 multi_step=0.250
  pick=groq-cheap tier=cheap confidence=0.750
  usage={"input_tokens":551,"output_tokens":38,"cost":0.000023142,"is_byok":false,"cost_details":{"upstream_inference_cost":0.000023142,"upstream_inference_prompt_cost":0.000023142,"upstream_inference_completions_cost":0}}
CASE: Fix a race condition in the payments ledger so concurrent charges cannot double-spend
  OK latency=486ms sensitive=0.980 multi_step=0.930
  pick=groq-strong tier=strong confidence=0.980
  usage={"input_tokens":557,"output_tokens":38,"cost":0.000023394,"is_byok":false,"cost_details":{"upstream_inference_cost":0.000023394,"upstream_inference_prompt_cost":0.000023394,"upstream_inference_completions_cost":0}}

RESULT: Jev answered both cases. Shadow-mode hosted engine is safe to enable.
```

## What this proves

- Jev is reachable from inside Docker through OpenRouter alpha decisions.
- Two atomic noul questions work: `sensitive` and `multi_step`.
- Pick rule works: typo case -> cheap tier (`sensitive=0.020`,
  `multi_step=0.250`); race-condition payments case -> strong tier
  (`sensitive=0.980`, `multi_step=0.930`).
- Cost per call is about $0.00002 (551-557 input tokens, output free).
- Latency 486 ms to 3,057 ms. The 5 s shadow timeout in policy must hold.

## What this does not prove yet

- Shadow mode inside a live routed task (next step: run one task, read
  `hosted_shadow` in `traces/decisions.jsonl`).
- Active mode behaviour on a live task.

## Next

Policy 0.7.0 changed after this test: `engines.active: hosted`,
`engines.hosted.enabled: true`, `mode: shadow` unchanged. Regenerate
`POLICY.md`, run unit tests, then one routed task.
