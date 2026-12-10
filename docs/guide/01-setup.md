# Setup

## Install and invoke

The [repository README](../../README.md#install) has the install commands. Claude Code and Codex install the same package from the repository root, so there is nothing host-specific to build. Open a new chat afterward. In Claude Code, type `/jimmy:jimmy`. In Codex, ask for `jimmy` by name.

Keep one Jimmy install per host. Two copies give the router two sets of skills that may disagree.

## Models and reviewer settings

You don't have to configure anything. Delegates and reviewers run on the model of the session that started them. If you want more reviewers, more rounds, or named fast and deep models, write the optional TOML file described under [settings](../efficiency.md#settings). Jimmy reads it only when it picks a delegate or reviewer. A model pinned in an agent's own definition still beats the file.

What Jimmy can delegate, schedule, or search depends on the tools your host exposes in that session. Jimmy does not install a scheduler or a background service.

## After replacing an older install

Old preferences don't carry over just because a config file exists somewhere. Ask Jimmy to check:

```text
/jimmy I replaced my old jimmy install. check which settings this one actually reads and which model a delegate runs on.
```

It reports the file it reads, any old preference that has no key in the [schema](../settings.schema.json), which keys fall back to defaults, and the model a real delegated task ran on. The steps it follows are in [after replacing Jimmy](../efficiency.md#after-replacing-jimmy). Trust that report, not your memory of the old config.

## The runtime is optional

The skills work alone. Install the TypeScript runtime only when you want `jimmy run` to carry a plan of PRs for you. Its prerequisites (Node 26, pnpm, `gh`, the `claude` CLI, and a sandbox on Linux) are in [before you start](../runtime-guide.md#before-you-start).

Next: [Everyday workflow](02-everyday-workflow.md).
