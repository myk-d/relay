# Phase: discover (track full)

1. Slug for the feature (2–4 words, kebab-case): `relay state <id> set feature=<slug>`. No `{{paths.docs}}/product.md` → mention `relay-product` once (it gives every later feature its context); go on without it if the user says so.
2. **product** writes `{{paths.docs}}/features/<slug>/requirements.md` ([running-roles.md](running-roles.md)).
3. Offer the **challenger** in one line ("want the questions nobody asked?"). If yes, run it and show the user its questions; record their answers in `requirements.md`.
4. Show the user the Summary, the AC and the open questions. {{#ask.discover}}**Wait for their "yes"** (`relay state <id> status waiting --reason "requirements approval"`); changes → update and show again.{{/ask.discover}}{{^ask.discover}}Go on unless there are open questions.{{/ask.discover}}
5. `relay state <id> advance` (→ `design`).
