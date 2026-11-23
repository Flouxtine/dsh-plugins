# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.4.1] - 2026-11-23

### Fixed

- Settings saves merge instead of replacing wholesale: a partial or buggy
  payload (the kind a crashed client can emit) can no longer wipe the models
  that are already configured. Absent fields keep their current value;
  present fields are sanitized as usual. Regression-tested: a `{mode}`
  -only save keeps every configured target.

## [1.4.0] - 2026-11-23

### Added

- **Quality gate & escalate** (optional, route mode): the FrugalGPT half the
  route mode was missing. When the cheap model answers, the decision model
  judges the draft and escalates the task to the complex model when it falls
  short. The gate only runs when the complex fallback is configured, so the
  verdict "escalate" always means an escalation happened; unparseable or
  feedback-less checks pass. The flow diagram draws the simple → complex
  escalation link, result cards show the gate verdict, reason, raw check, and
  per-stage timings, and stats gain an "escalated" counter. Route mode now
  mirrors plan mode: execute + check + fallback.
- **History export**: `GET /export-history` plus an Export button downloads
  the full run records (prompts, decisions, strategies, reviews, gates,
  answers, timings, usage) as JSON for offline auditing.
- **Decision cache**: identical prompts skip the classifier (bounded in-process
  LRU of 128 parsed decisions), so rerunning a prompt pays only execution.
  Cache hits are marked on the run record.

### Changed

- Provider/model discovery is cached for 60 seconds: the panel refetches
  `/state` after every run, and some providers hit the network to list models.
- Planning tokens now include the quality-gate call; execution tokens include
  the escalated re-run.

## [1.3.1] - 2026-11-23

### Fixed

- White screen when the refreshed client ran against an older host half: the
  browser can pick up a new `client.js` with nothing more than a page
  refresh, but the host process keeps its old settings shape, so flipping to
  plan mode fed `undefined` targets into the model pickers and crashed the
  React tree. The client now normalizes every settings payload against the
  full schema (`normalizeSettings`), and `TargetPicker` tolerates a missing
  value; against an older host the panel degrades to route mode instead of
  blanking.
- New render smoke test (`test/client.mjs`) drives the whole component tree
  with a stub React, audits both locale dictionaries against every `t()`
  call, and pins the old-host white-screen repro as a regression case.

## [1.3.0] - 2026-11-22

### Changed

- Strategy stage is now task-adaptive instead of a fixed step template: the
  strategy model writes the intermediate artifact the task actually needs
  (an outline for a document, a spec for code, a step plan for a procedure),
  bounded to ~200 words with a "Goal:" opening and an "Output:" closing line.
  This aligns the plan mode with the industry's prompt-chaining /
  planner-executor pattern ("outline the document, then write it from the
  outline").

### Added

- **Review & revise** (optional, plan mode): the evaluator-optimizer half of
  the market pattern. After the executor drafts its answer, the strategy
  model reviews the draft against the task and its strategy; a failed review
  orders exactly one revision with the reviewer's feedback. Bounded to one
  round, gated by a switch in the models card, and shown as a fourth node in
  the pipeline diagram. An unparseable review passes, and a fail without
  feedback passes too, so a broken or terse review never burns extra model
  calls — verdict "revise" always means a revision actually happened.
- Result cards show the review verdict (passed / revised after review), the
  reviewer's feedback, the raw review, and per-stage timings for the review
  and revision calls; token counts now separate execution tokens (including
  the revision) from planning tokens (strategy + review).

## [1.2.0] - 2026-11-22

### Added

- **Plan → execute mode**: a second cascade philosophy beside routing. A single
  strategy model thinks fast and writes a compact execution strategy; the
  next-tier executor model receives the task together with that strategy
  (fenced in `<task>`/`<strategy>` blocks) and carries it out. Both stages
  always run; the routing toggle only exists in route mode.
- Mode switcher in the panel header; the flow diagram, model pickers, and
  subtitle adapt to the active mode (relay pipeline vs. branch).
- Plan-mode runs record the raw strategy, its token usage, and a
  strategy/execution/total timing breakdown; stats gain a "plan-executed"
  counter and the planning-token stat now sums decision + strategy tokens.
- Strategy text is delimiter-stripped before being embedded in the executor
  prompt, so model output cannot forge a second section.

## [1.1.0] - 2026-11-22

### Added

- Cancel button during a run: aborts the in-flight request; the server stops
  the model call when the client disconnects and records the cancelled run.
- Clickable history: select any past run to reload its full record (prompt,
  decision, answer, timing breakdown) from the new `GET /run-detail` route.
- Run again: re-execute the prompt of the current or a selected historical run.
- Two-step "clear history" action backed by the new `POST /clear-history` route.
- Per-run timing breakdown (decision / execution / total) and two new stats:
  average run duration and the share of runs routed to the simple model.

## [1.0.0] - 2026-11-11

### Added

- Initial release of the `model-cascade` bundle: a left-sidebar panel that runs
  a two-stage model cascade. A strong decision model classifies the task, then
  either the small (simple) or strong (complex) model executes it.
