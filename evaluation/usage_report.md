# Usage report: final full-dataset run

Run that produced `output.csv`: `code/main.py --investigate --allow-llm` (log `experiments/2026-10-24-1840-final-run.jsonl`).
Requests in the evaluation set: 518. Provider: **OpenRouter**. Model: **anthropic/claude-haiku-5.5** (single model).

Most responses in the final run came from the on-disk cache written when the calls were first made
(same prompts, temperature 0). Token counts and cost below are the ones the provider returned for each call
when it was first made, so they are the real cost of producing this output from scratch.

## Per stage

| Stage | Model calls | New calls in final run | Input tokens | Output tokens | Total tokens | Cost (USD) |
|---|---|---|---|---|---|---|
| Screenshot extraction (11 PNG evidence files) | 11 | 0 | 37,401 | 13,181 | 50,582 | $0.0103 |
| Request classification (22 batches × 25 texts, 518 eval + 32 samples) | 22 | 0 | 46,045 | 27,617 | 73,662 | $0.0184 |
| Bounded investigator (10 triggered eval cases, tool rounds) | 28 | 0 | 90,840 | 13,321 | 104,161 | $0.0157 |

## Per model and overall

| Provider / model | Calls | Input tokens | Output tokens | Total tokens | Cost (USD) | Avg tokens / request | Avg cost / request |
|---|---|---|---|---|---|---|---|
| OpenRouter / `anthropic/claude-haiku-5.5` | 61 | 174,286 | 54,119 | 228,405 | $0.0445 | 440.9 | $0.000086 |
| **Overall** | **61** | **174,286** | **54,119** | **228,405** | **$0.0445** | **440.9** | **$0.000086** |

- Cost is the amount OpenRouter reported per call (`usage.cost`). Cross-check with list prices ($0.10 / $0.50 per million input / output tokens): $0.0445.
- Averages divide by the 518 evaluation requests (classification batches also carry the 32 public samples).
- 508 of 518 requests needed no investigator call; the deterministic pipeline (parsing, identity, linking,
  state, policy, steps, validation) uses no model.
- Labels without a recorded original call: none.

## All model calls made during development (every call ever sent, per experiment log)

The final run above reuses most of these responses from the cache; this table is the actual money spent.

| Experiment | Calls | Input tokens | Output tokens | Cost (USD) |
|---|---|---|---|---|
| `2026-10-24-1645-classify-and-vision.jsonl` | 33 | 83,446 | 40,798 | $0.0287 |
| `2026-10-24-1811-investigator-samples.jsonl` | 8 | 20,538 | 3,487 | $0.0038 |
| `2026-10-24-1815-investigator-eval.jsonl` | 29 | 93,651 | 13,965 | $0.0163 |
| `2026-10-24-1836-final-run.jsonl` | 2 | 5,721 | 934 | $0.0010 |
| **Total spent** | **72** | **203,356** | **59,184** | **$0.0499** |

Difference from the final-run table: the 8 sample-only investigator calls and the 3 superseded case_63
investigator calls (its inputs changed after the identity-conflict rule, so it was re-investigated).
