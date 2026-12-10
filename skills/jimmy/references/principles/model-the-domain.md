# Model the Domain

Put a domain rule in one data structure that matches it, instead of spreading it across conditionals. The right structure deletes branches and rules out bad states.

**Applies when** you write stateful or lifecycle logic; when a change adds one more branch to an existing if/else chain or a second flag that must stay in sync with the first; or when a new requirement does not fit the current model.

**What it changes.** Choose the structure before writing the logic around it:

- A state machine or tagged union instead of several booleans that describe one lifecycle.
- A lookup table or registry instead of the same switch repeated across files.
- A reducer or event model instead of mutations scattered through handlers.
- A module that owns one body of domain knowledge, instead of modules named for steps (load, validate, save) that each repeat the same rules.

When a new requirement arrives, reshape the model so it would look as if the requirement had always been there. Bolting a special case onto a model that does not fit it is how the scattered branches start.

**The test:** does the change add a branch, or a row? If a new case means editing several conditionals in several files, the model is missing. If it means adding one entry to one structure, the model is doing its job.

**Limit.** Do not build a model the code does not need yet. If the current shape is local, clear, and unlikely to grow, leave it. A structure that adds indirection without removing a branch, a duplicate rule, or a bad state fails [Minimize Reader Load](minimize-reader-load.md).
