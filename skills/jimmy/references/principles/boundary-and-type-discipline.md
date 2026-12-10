# Boundary and Type Discipline

Check untrusted data once, where it enters, and turn it into a type that cannot hold a bad state. Inside, trust that type.

**Applies when** you write code that reads a request, file, config, environment variable, database row, or another service's reply; when you design a function signature or data type; or when review finds the same check repeated in several places.

**What it changes.**

- **Parse at the edge.** Raw input becomes a named domain type in one parse function at the point it crosses in. Code past that point takes the domain type, not the raw shape, and does not check it again.
- **Make bad states impossible to build.** Use a tagged union for "one of these cases", required fields for data that is always present, and a closed set of values instead of a free string. Handle every case, and let the compiler flag a new one.
- **Brand only where values get mixed up.** A distinct `OrderId` type earns its place when an order ID has been passed where a user ID was expected. Leave ordinary values plain.
- **Keep already-checked values.** Once an identifier or record is validated, pass that value on. Do not swap it for an optional bag of loose parameters that the next function has to recheck.
- **Derive from the source of truth.** When a schema, migration, or API spec owns a shape, generate or derive the type from it rather than writing a second copy by hand.
- **Keep wire types at the edge.** The module's public surface speaks domain types. Transport, storage, and framework types stay behind it.

**The test:** pick a value deep in the code and ask where it was last checked. If the answer is "at the boundary, and the type says so", you are done. If it is "here, again", or "nowhere, it is a string", move the check to the edge or tighten the type.

**Limit.** This is about trust boundaries, not every function call. A defensive check inside trusted code adds noise and suggests the type is lying. For TypeScript syntax and patterns, see the [TypeScript best practices](../../../typescript-best-practices/SKILL.md) skill.
