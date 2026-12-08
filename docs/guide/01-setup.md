# Set up Jimmy

Install the repository-root marketplace using the commands in the repository README. Both hosts install the same package; start a new chat after installation and invoke Jimmy using the host's native skill syntax.

No model configuration is required. Delegates inherit the parent model unless the user has explicitly configured a supported override. To tune reviewer counts and models, write the optional [settings file](../efficiency.md#settings); Jimmy reads it only when it picks a delegate or reviewer, and a model named in an agent's own definition still wins.

Available tools determine delegation, history access, and future wakeups. Jimmy does not install an execution or automation service.

## After replacing Jimmy

When this installation replaces another Jimmy package, check what it actually reads before trusting old preferences. This one-time check is the only time Jimmy reads settings outside a delegate or reviewer choice, and the only time it looks at a second path: the previous config, at the location the user or the old package's documentation gives.

- **Settings file.** Name the file this installation reads (`JIMMY_SETTINGS`, else `~/.config/jimmy/settings.toml`). Preferences carry over only when they sit in that file as `[review]` keys valid under the [settings schema](../settings.schema.json); a config at any other path carries nothing.
- **Unrepresented preferences.** List legacy preferences with no schema key, such as role-specific models, budgets, and review options other than reviewer count, rounds, and tier models. Nothing reads them.
- **Silent defaults.** If the previous config still exists but the file above is missing, Jimmy runs on defaults. An invalid key falls back to its default alone. Report which keys run on defaults instead of assuming the old preferences apply.
- **Effective model.** Run one delegated task and report the model and effort the host shows for the delegate. If the host shows neither, report that gap; do not state an assumed value.

Next: [Route work through Jimmy](02-jimmy-mode.md).
