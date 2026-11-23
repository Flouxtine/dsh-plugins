# model-cascade

A two-stage model cascade for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness),
reachable from a left-sidebar entry. The panel supports two cascade
philosophies, picked by a mode switch in the header:

- **Route** — a strong **decision** model reads the task and classifies it as
  `simple` or `complex`. The cascade then executes the task with the matching
  model: the small, fast model for routine work, the strong model for
  everything else.
- **Plan → execute** — a single **strategy** model thinks fast and writes a
  compact execution strategy; the next-tier **executor** model receives the
  task together with that strategy and carries it out. Both stages always run,
  which turns the cascade into a relay instead of a branch.

The plan mode follows the industry's standard two-model pattern (Anthropic
calls it *prompt chaining* — "outline the document, then write it from the
outline"; the Plan-and-Solve paper calls it "devising a plan, then carrying
out the subtasks according to the plan"):

1. **Strategy** — task-adaptive: an outline for documents, a spec for code,
   a step plan for procedures; bounded to ~200 words so the stage stays fast.
2. **Execute** — the executor gets the task plus the fenced strategy and
   follows it.
3. **Review & revise** (optional switch) — the evaluator-optimizer round: the
   strategy model reviews the draft and can order exactly one revision.

Route mode closes the same loop with the FrugalGPT-style **quality gate**
(optional switch): when the cheap model answers, the decision model checks the
draft and escalates to the strong model when it falls short. Identical
prompts reuse a cached routing decision, so reruns skip the classifier.

Both modes record every stage — decision/strategy, execution, review/gate,
revision/escalation — with per-stage timings and token counts, and the full
history can be exported as JSON from the panel.

The panel draws the flow for the active mode, keeps the last runs, and
reports how often the cheap model was enough.

## Install

From a local checkout:

```sh
dsh plugin --profile <name> add link:<absolute path to this directory>
```

Or from GitHub with a subdirectory git spec:

```
github:Flouxtine/dsh-plugins#main&path:/model-cascade
```

## Use

1. Open the **Model Cascade** panel from the left sidebar.
2. Pick a mode, then the models it needs: decision/complex/simple for route
   mode, strategy/executor for plan mode.
3. Type a task and press **Run**.
4. Read the decision (or the raw strategy), the answer, the per-run token
   usage, and the timing breakdown per stage.

In route mode the switch at the top enables the routing stage; with it off,
every task goes straight to the complex model. Plan mode has no such switch:
the strategy stage is the point of the mode, so both stages always run. The
strategy model is asked for a bounded, task-adaptive plan (a "Goal:" line,
the strategy itself, an "Output:" format line, under ~200 words), so the
strategy stage stays fast and cheap. Turn on **Review & revise** to let the
strategy model check the executor's draft and order one revision when it
falls short; the verdict, feedback, and raw review are kept on the run record.
In route mode, turn on **Quality gate & escalate** to let the decision model
check the simple model's draft and re-run the task on the strong model when
it falls short.

A running task can be cancelled; the server stops the model call and records
the run as cancelled. Click any history row to reopen that run's full record,
and use **Run again** to repeat a previous prompt (identical prompts reuse the
cached routing decision). History can be cleared with a two-step button or
exported as JSON for offline auditing. Stats cover run counts per route,
escalations, execution and planning tokens, average duration, and the share
routed to the simple model.

## Design notes

The cascade is an explicit run, not an agent-loop interceptor. DeepSeek Harness
freezes every agent-loop request and treats the session log as the only source
of truth, so a plugin must not silently re-route a logged request to a different
model. Running the cascade from the panel keeps the request the model actually
served, and the run record keeps the decision auditable.

Settings live in `$DSH_HOME/model-cascade-settings.json`; run history lives in
`$DSH_HOME/model-cascade-history.json` (latest 50 runs). Both are caches the
panel can rebuild.

## License

MIT — see [LICENSE](LICENSE).
