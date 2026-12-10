# Minimize Reader Load

Code is maintainable when a reader can find where a value comes from and what can change it without a long trace. Every layer and every piece of hidden state costs that reader time.

**Applies when** you add a wrapper, helper, hook, service, or new API; when a caller grows to accommodate a change; or when review finds code that takes several hops to follow.

**What it changes.** Count two things: the hops between a question and its answer, and the mutable state a reader has to keep in mind. Either one can make code hard to follow on its own.

- **Prove an abstraction at its call sites.** Before adding a layer, write the rough caller code with it and without it. Keep it only if the existing callers get shorter or clearer. A new API that does the same thing as an old one under a new name is a second thing to learn, not a simplification.
- **Collapse pass-through layers.** A function that forwards its inputs without making a decision or doing real work goes. A small function that gives a distinct step a clear name stays, even with one caller.
- **Keep callers thin.** When a feature makes its callers carry new flags, state, or branching, move that work behind the callee instead.
- **Shrink state.** Prefer returned values over mutation, locals over fields, and derived values over copies that must be kept in sync.
- **State an invariant once,** at the boundary that guarantees it, not in each consumer.

**The test:** can someone new to the file answer "where does this value come from?" and "what can change it?" in under a minute? And for a new abstraction: is the caller diff smaller with it than without it?

**Limit.** Flat is not automatically better. A long function that does four jobs is high load too; split it along [Functional Composition](functional-composition.md) lines. The goal is less to hold in mind, not fewer files.
