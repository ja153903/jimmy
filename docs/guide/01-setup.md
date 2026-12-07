# Set up Jimmy

Install the repository-root marketplace using the commands in the repository README. Both hosts install the same package; start a new chat after installation and invoke Jimmy using the host's native skill syntax.

No model configuration is required. Delegates inherit the parent model unless the user has explicitly configured a supported override. To tune reviewer counts and models, write the optional [settings file](../efficiency.md#settings); Jimmy reads it only when it picks a delegate or reviewer, and a model named in an agent's own definition still wins.

Available tools determine delegation, history access, and future wakeups. Jimmy does not install an execution or automation service.

Next: [Route work through Jimmy](02-jimmy-mode.md).
