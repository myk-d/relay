# Phase: spec (track standard)

1. Slug: `relay state <id> set feature=<slug>`.
2. **product** writes a short `{{paths.docs}}/features/<slug>/requirements.md` (≤ 40 lines). With a UI change, **ux** adds a `## UX` section to it (flow, states, copy). With data changes, **data** adds a `## Data` section.
3. Show the user Summary, AC, open questions. {{#ask.spec}}**Wait for their "yes"**.{{/ask.spec}}{{^ask.spec}}Go on unless there are open questions.{{/ask.spec}}
4. Commit the doc as [docs.md](docs.md) says, then `relay state <id> advance` (→ `plan`) and follow [plan.md](plan.md).
