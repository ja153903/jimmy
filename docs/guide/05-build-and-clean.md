# Build the change and clean the diff

The build playbooks share one discipline. Say what you observed, and let the playbook demand the evidence. This page shows what to put in the prompt for each common build task, then the cleanup habit that keeps diffs reviewable.

## Prompt each build playbook with what you know

A bug prompt states the symptom and asks for a reproduction first:

```text
/jimmy this command emits two records after a retry. repro first, then fix and verify.
```

A feature prompt states the behavior and what must not change:

```text
/jimmy add a --json flag. text output stays byte-identical. verify both forms.
```

A refactoring prompt pins behavior before structure moves:

```text
/jimmy move parsing into one module, zero behavior change. record the current output first and prove it's unchanged after.
```

A perf prompt states the measurement, not an impression:

```text
/jimmy startup takes 1.8s on this fixture. trace it, fix the measured cause, show me before and after.
```

Each of these routes to its playbook ([Bug fix](../../skills/jimmy/playbooks/bug-fix.md), [Feature](../../skills/jimmy/playbooks/feature.md), [Refactoring](../../skills/jimmy/playbooks/refactoring.md), [Perf issue](../../skills/jimmy/playbooks/perf-issue.md)), and the playbook supplies the steps you didn't type: reproduce before fixing, name the data shape before implementing, pin behavior before restructuring, profile before optimizing.

For sustained improvement of one number, Perf issue has a [sustained optimization](../../skills/jimmy/playbooks/perf-issue.md#sustained-optimization) loop. Give it the metric, a target, and a floor on attempts, and it loops one hypothesis at a time with a frozen measurement harness. It keeps wins and reverts everything else.

Both perf paths run [the benchmark checklist](../../skills/jimmy/playbooks/perf-issue.md#benchmark-checklist) on their numbers. A single fix vets its baseline and every number after it, and sustained optimization vets its harness before freezing it. [Verify and ship](./06-verify-and-ship.md#vet-a-measured-number-with-the-benchmark-checklist) shows when to type it yourself.

Sometimes you want the cause before any fix. For slowness or memory growth, the [Perf issue playbook](../../skills/jimmy/playbooks/perf-issue.md#diagnosis-only) has a diagnosis-only mode: it reads the profile you captured, or takes one, and maps the hot frame to source. For an alert or a failing test, [Investigation](../../skills/jimmy/playbooks/investigation.md) lines the signal up against recent deploys and flags. Both return a diagnosis, not a fix:

```text
/jimmy here's a cpuprofile from the slow startup. tell me where the time goes and which source lines own it. no fix yet.
```

## Write the failing test first with TDD

When a bug has a cheap local test path, the whole prompt can be two words:

```text
TDD implement
```

In context, that's enough. [TDD](../../skills/jimmy/playbooks/bug-fix.md#test-first-tdd) writes the smallest test that fails for the intended reason, then the fix, then reruns the test. If a test would need broad harness setup or brittle mocks, the skill says so and uses the closest executable check instead. Don't force a test where a real command is stronger evidence.

## Load the TypeScript rules by name

[`typescript-best-practices`](../../skills/typescript-best-practices/SKILL.md) turns the type-system principles into concrete rules: discriminated unions, `unknown` at boundaries, exhaustive variants, schema-derived types. It loads on its own when a task reads or edits `.ts` or `.tsx` files. Type `/typescript-best-practices` to force it when the agent skipped it.

## Clean before you commit

The [Opening a PR playbook](../../skills/jimmy/playbooks/opening-a-pr.md) runs `/deslop` on the diff before each commit and applies [the unslop pass in `/technical-writing`](../../skills/technical-writing/SKILL.md#cut-ai-tells-unslop) to the PR description and commit bodies. `/deslop` is a separate plugin, not part of Jimmy, and the playbook uses it only when it's installed. If you don't have it, ask for the same outcome in plain words: remove narrating comments, unsupported guards, dead compatibility paths, and unrelated edits.

For prose, the unslop pass in `/technical-writing` takes a target and any extra rules you have:

```text
the unslop pass in /technical-writing the readme changes, no emdashes
```

You'll develop your own shorthand. The skill reads intent fine from terse prompts like `unslop that, tighten it`.

## Comments get checked in review

Comments need a reader who didn't write them. An author defends its own comments. So the comment check lives in [`/pr-review`](../../skills/pr-review/SKILL.md#check-comments), which runs during the final diff review. It flags narration, stale comments, commented-out code, and suppressions that hide a real bug. It keeps why and invariant notes, external constraints, public API docs, license headers, and tool directives. When a comment claims a rule like "do not remove", the review checks whether the rule is real and recommends a type, test, or lint to hold it, with `/correct` for a recurring class.

The division of labor is worth keeping straight. `/deslop` cleans slop out of the code, the unslop pass in `/technical-writing` cleans it out of prose, and `/pr-review` judges the comments.

**Pitfall:** cleanup is not optional polish. A diff with narrating comments and defensive dead weight reads as unfinished to reviewers, and the extra code is where the next bug hides. If the diff feels padded, say `deslop it` before you commit, not after review calls it out.

Next: [Verify and ship](./06-verify-and-ship.md).
