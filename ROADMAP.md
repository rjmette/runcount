# RunCount Roadmap

Last reviewed: 2026-12-28

## Vision / product goals

Make [straight pool (14.1)](README.md) easy to score at the table. Keep turns, fouls and timers accurate through interruptions. Let players review their own matches and choose when to share a score.

## Current baseline

- **Shipped on web.** The [production workflow](https://github.com/rjmette/runcount/actions/runs/51885217551) succeeded on main at `410d7fe`. [PR #225](https://github.com/rjmette/runcount/pull/225) keeps scoring tied to the recovered match, preserves pending writes and prevents stale final scores.
- **Merged and tested in browsers.** [PR #221](https://github.com/rjmette/runcount/pull/221) added phone and tablet regression coverage. [E2E tests](https://github.com/rjmette/runcount/actions/runs/51884657818) passed on #225.
- **Mobile testing.** The latest successful [TestFlight](https://github.com/rjmette/runcount/actions/runs/49965204514) and [Google Play](https://github.com/rjmette/runcount/actions/runs/51239764206) workflows used different revisions. Both predate #225. Device acceptance and public distribution remain unconfirmed.

## Now

- [#234](https://github.com/rjmette/runcount/issues/234) — Show both cumulative scores in completed summaries and History. Count changes between outright leaders across ties and highlight each player’s longest completed runs. Use recorded replay entries only and explain when the result cannot be verified.

- [#232](https://github.com/rjmette/runcount/issues/232) — Keep both scores and every scoring and utility button in view in iPad landscape as browser height changes. Use a compact header and respect safe areas. Physical iPad acceptance remains open after browser testing.

- [#230](https://github.com/rjmette/runcount/issues/230) — Ryan sometimes starts scoring before the lag is decided. Allow changing the opening breaker until the first recorded event, keeping the match clock running. Undo never restores editing. Only new games explicitly saved with a pending break qualify because older empty histories can also mean an undone shot.

- **Validation needed** — Reconcile the [1.0.11 checklist](docs/releases/1.0.11-checklist.md) with the intended SHA and build numbers. Record upgrade, sign-in, offline restart, two-way sync and account isolation results on both platforms. Verify [iPhone design parity and one complete match](https://github.com/rjmette/runcount/issues/146).
- **Ready** — Remove personal addresses and internal URLs from the [release guide](RELEASING.md) while keeping its instructions usable ([#172](https://github.com/rjmette/runcount/issues/172)).

## Next

- **Ready** — Make the [shooter, run and two-foul warning](https://github.com/rjmette/runcount/issues/190) readable without color and [restore focus after dialogs](https://github.com/rjmette/runcount/issues/194). Check long names and both tablet orientations for [1.0.12](https://github.com/rjmette/runcount/milestone/6).
- **Ready** — Align [live scoring, undo and replay](https://github.com/rjmette/runcount/issues/201) for [1.1.0](https://github.com/rjmette/runcount/milestone/7). Compare state after every action, including rack changes and winning shots, before relying on [historical corrections](https://github.com/rjmette/runcount/issues/202).

## Later

- **Ready** — Offer [opt-in guest spectator links](https://github.com/rjmette/runcount/issues/174) for 1.2.0. Viewers see a stale-score warning offline. Stopping sharing must permanently disable the old link.
- **Ready** — Compare [two players from saved matches](https://github.com/rjmette/runcount/issues/210) in 1.3.0. Count either seat order and use only history visible to the current guest or account.
- **Ready** — Keep the [Denver demo](https://github.com/rjmette/runcount/milestone/4) private, use sanitized data and follow the [wave order](https://github.com/rjmette/runcount/milestone/9) without writing to the live league system.

## Decisions, dependencies and open questions

**December 27, 2026** — Ryan declined a user-facing practice match, scoring tutorial or demo match. Users want to start real matches directly, so a separate practice flow adds unnecessary complexity. Keep synthetic scoring scenarios for internal developer testing only. Do not propose this feature again unless Ryan reopens the decision.

Which builds should receive final device checks? Repeat affected checks when the candidate changes. Paid Device Farm runs require a cost estimate and explicit approval under [AGENTS.md](AGENTS.md). Public release requires separate approval. Even a docs-only push to main triggers the [web deployment workflow](.github/workflows/deploy.yml).

## Sources and maintenance

Use the linked issues for acceptance criteria and milestones for sequencing. Ready means the outcome is defined, with no delivery date implied. Update this page and its review date when priorities change or evidence arrives. Keep the [release notes](docs/releases/1.0.11-notes.md) and checklist as the detailed candidate record.
