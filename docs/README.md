# Cognis docs

Precedence when sources disagree: Constitution > ADRs > code (`registry.ts`, `contracts.ts`, `manifest.json`) > everything else.

## Live
- [`COGNIS_ENGINEERING_CONSTITUTION.md`](COGNIS_ENGINEERING_CONSTITUTION.md): the highest-authority engineering reference.
- [`adrs/`](adrs/): architecture decision records (index in `adrs/README.md`). The latest are ADR-025 (Think-through), ADR-026 (opt-in enrichment, typing privacy), ADR-027 (panel) ADR-028 (90-day event history) and ADR-029 (unused contracts removed).
- [`audits/`](audits/): the M11/M12 reasoning, including why M12 is blocked.
- [`sprint plans/`](sprint%20plans/): the Build Brief (intent) and the per-person sprint plans.
- [`proposals/`](proposals/): drafts awaiting approval (currently the Think-through P0 findings and the Constitution v1.2 amendment draft).
- [`research/`](research/), [`evaluation/`](evaluation/), [`benchmarks/`](benchmarks/): intern analyzer studies and regression bands.

## Archive
[`archive/`](archive/) holds the build history: `implementation-plans/` (pre-build RFCs), `implementation-overviews/` (post-hoc walkthroughs), and `milestones/` (M0–M11 summaries). These record how the system got here and go stale. Check the code before relying on them, for example on event counts and the manifest.
