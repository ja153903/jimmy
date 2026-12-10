# Smallest Shippable Change

Ship the least change that fixes the observed problem and can land on its own. Widen only when you can say what the wider work buys.

**Applies when** a fix starts touching other services, other flows, or a second PR; when a refactor or new abstraction rides along with a fix; or when a cleanup could delete more than the task names.

**What it changes.** Before you widen, write down three things: the entry point where the failure was seen, the smallest fix that ships by itself, and what the broader work would need. Ship the small fix first. Offer the broader work as a follow-up the user can accept or decline. When removing something, take the dead weight out before you build on top of it, so the new code lands on the simpler base.

- Fix what was observed, not every sibling you suspect. Report the siblings.
- Design for the callers that exist today, not for imagined ones. Add a guard, parser, or option only when a real input needs it.
- Keep deletion inside the boundary the user drew. Retiring one path does not license removing shared code that other paths still render or call.
- A diff that grows past one review pass is a sign the fix widened. Split it or cut it back.

**The test:** can you name the failing entry point, and does every file in the diff trace back to fixing it? A file that does not is either a follow-up or a separate change.

**Limit.** Small is not the same as a symptom patch. If the smallest change that removes the root cause touches three files, that is the fix. And small does not override a check or a boundary the repository requires: a parse at a trust boundary or a type that rules out a bad state stays, even when it costs lines. See [Boundary and Type Discipline](boundary-and-type-discipline.md).
