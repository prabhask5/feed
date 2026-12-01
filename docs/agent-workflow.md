# Working on Feed with an AI agent

Feed is built milestone by milestone by an AI coding agent (Claude Code), reviewed by the owner. This file is the contract.

## Every session

1. Read `CLAUDE.md`, `docs/milestones.md`, and the spec files the current milestone names. For anything visual, read spec 03 in full every time.
2. Work on **one milestone (or one coherent part of it) per branch**: `m<N>-<short-name>`.
3. **Tests first:** turn the acceptance criteria into failing tests in `tests/`, then implement until they pass. Every new screen comes with its visual baselines and its performance trace in the same pull request.
4. Run the quick checks before every push; never push red. Merges need the `required` check.
5. If the spec is wrong, ambiguous or missing something: decide, then update the spec (and `CLAUDE.md` if architecture changes) **in the same pull request**, and say so in its description.
6. **Cleanup pass** before the pull request (top of `docs/milestones.md`); `scripts/check-hygiene.sh` green. The repository must be publishable after every pull request.
7. Open a pull request: what changed, which acceptance criteria are covered (with test names), **measured budget numbers** for anything on screen, **screenshots** (phone and desktop, day and night) for anything visible, spec changes, anything deferred (as unchecked boxes in `docs/milestones.md`). Add the `preview` label when the change is visible.

## Design and speed, together

- The look is the product and speed outranks it. When an effect cannot meet its budget, find another way to get the same feeling (bake it, pre-render it, run it once) before dropping it, and say in the pull request what was traded.
- Never ship "programmer art". If a screen's art is not yet at the standard of the approved direction, say so in the pull request and leave the box unticked.
- Work from the toolkit: a new picture is made with `packages/paper`, not hand-written one-off SVG, so everything keeps one hand.
- Visual changes need the owner's approval in the pull request, with before and after screenshots.

## Hard rules

- Never run anything against the real system of the machine you are on beyond the build and tests: no system services, no writes outside the repository and temp directories.
- Never use the owner's real data; fixtures and the demo archive are invented.
- Never weaken a test, baseline or budget to make it pass without saying why in the pull request.
- Never add a dependency without a line in spec 20.
- Never add a request to a third party outside the switches of spec 05.
- Keep `README.md` user-facing and current for shipped behaviour only.
- Leave nothing behind: no commented-out code, scratch directories, notes files, unexplained skipped tests, unused code or dependencies.
- **The repository ends with no artifacts of how it was built** (spec 21). When you settle a decision, write the spec sentence as fact.
- Things only the owner can do (Dokploy, DNS, GitHub settings, choosing the design, measuring on the iPhone) are listed in the pull request under **Owner actions**, with exact steps.

## Kickoff prompt (paste into Claude Code at the repository root)

> Read CLAUDE.md, docs/milestones.md and docs/agent-workflow.md. Then start the first unchecked milestone. Before writing code, list the acceptance criteria you will turn into tests and any spec ambiguities with the decision you propose. Then implement on a branch, keep CI green, and open a pull request when the milestone (or a coherent part of it) is done.

## Continuing

> Continue with the next unchecked item in docs/milestones.md. Same rules as before.

## Slash command

`.claude/commands/next-milestone.md` contains the kickoff prompt so it can be run as `/next-milestone`.
