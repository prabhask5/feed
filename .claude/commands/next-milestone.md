Read CLAUDE.md, docs/milestones.md and docs/agent-workflow.md. Then start the first unchecked milestone (or the next unchecked item of the current one).

Before writing code:

1. List the acceptance criteria (from the spec files the milestone names) that you will turn into tests.
2. List spec ambiguities with the decision you propose; write accepted decisions into the spec.

Then, on a branch named m<N>-<short-name>: write the tests first in tests/, implement until they pass, keep every budget in budgets.json green, add visual baselines and a performance trace for every screen you add, do the cleanup pass (scripts/check-hygiene.sh green), tick the boxes in docs/milestones.md with the test names, and open a pull request describing the criteria covered, measured budget numbers, screenshots (phone and desktop, day and night) for anything visible, spec changes, owner actions, and anything deferred.

The look follows spec 03 and the approved visual baselines; speed (spec 17) outranks the look. Never touch this machine's real system beyond building and testing. Never use real personal data. Never commit secrets.
