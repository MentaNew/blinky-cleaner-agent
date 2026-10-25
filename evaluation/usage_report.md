# Usage report: final full-dataset run

Run that produced `output.csv`: `code/main.py --investigate --allow-llm` (log `experiments/2026-10-25-final-run.jsonl`).
Requests in the evaluation set: 518. Provider: **OpenRouter**. Model: **anthropic/claude-haiku-5.5** (single model).

Most responses in the final run came from the on-disk cache written when the calls were first made
(same prompts, temperature 0). Token counts and cost below are the ones the provider returned for each call
when it was first made, so they are the real cost of producing this output from scratch.

## Per stage

| Stage | Model calls | New calls in final run | Input tokens | Output tokens | Total tokens | Cost (USD) |
|---|---|---|---|---|---|---|
| Screenshot extraction (11 PNG evidence files) | 11 | 0 | 37,401 | 13,181 | 50,582 | $0.0103 |
| Request classification (22 batches × 25 texts, 518 eval + 32 samples) | 22 | 0 | 46,045 | 27,617 | 73,662 | $0.0184 |
| Bounded investigator (156 triggered eval cases, tool rounds + JSON retries) | 493 | 0 | 1,840,283 | 238,083 | 2,078,366 | $0.3031 |

## Per model and overall

| Provider / model | Calls | Input tokens | Output tokens | Total tokens | Cost (USD) | Avg tokens / request | Avg cost / request |
|---|---|---|---|---|---|---|---|
| OpenRouter / `anthropic/claude-haiku-5.5` | 526 | 1,923,729 | 278,881 | 2,202,610 | $0.3318 | 4,252.1 | $0.000641 |
| **Overall** | **526** | **1,923,729** | **278,881** | **2,202,610** | **$0.3318** | **4,252.1** | **$0.000641** |

- Cost is the amount OpenRouter reported per call (`usage.cost`). Cross-check with list prices ($0.10 / $0.50 per million input / output tokens): $0.3318.
- Averages divide by the 518 evaluation requests (classification batches also carry the 32 public samples).
- 362 of 518 requests needed no investigator call; the deterministic pipeline
  (parsing, identity, linking, state, policy, steps, validation) uses no model.
- Labels without a recorded original call: none.

## All model calls made during development (every call ever sent, per experiment log)

The final run above reuses most of these responses from the cache; this table is the actual money spent.

| Experiment | Calls | Input tokens | Output tokens | Cost (USD) |
|---|---|---|---|---|
| `2026-10-24-1645-classify-and-vision.jsonl` | 33 | 83,446 | 40,798 | $0.0287 |
| `2026-10-24-1811-investigator-samples.jsonl` | 8 | 20,538 | 3,487 | $0.0038 |
| `2026-10-24-1815-investigator-eval.jsonl` | 29 | 93,651 | 13,965 | $0.0163 |
| `2026-10-24-1836-final-run.jsonl` | 2 | 5,721 | 934 | $0.0010 |
| `2026-10-25-0008-investigator-expectation-samples.jsonl` | 34 | 104,863 | 16,987 | $0.0190 |
| `2026-10-25-0021-investigator-expectation-eval.jsonl` | 436 | 1,383,440 | 208,862 | $0.2428 |
| `2026-10-25-0120-investigator-v2-samples.jsonl` | 44 | 138,757 | 23,415 | $0.0256 |
| `2026-10-25-0123-investigator-v2-eval.jsonl` | 493 | 1,840,283 | 238,083 | $0.3031 |
| `2026-10-25-0124-orchestrator-samples.jsonl` | 254 | 332,834 | 10,356 | $0.0385 |
| **Total spent** | **1333** | **4,003,533** | **556,887** | **$0.6788** |

Difference from the final-run table (807 calls, $0.3470): investigator runs on the public samples, and earlier investigator
runs whose inputs later changed (cases were re-investigated when new rules changed what the investigator
sees), so their responses are no longer used by the final output.
