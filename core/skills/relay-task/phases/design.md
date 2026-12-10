# Phase: design (track full)

1. **architect** writes `{{paths.docs}}/features/<slug>/design.md`.
2. **data** fills `## Data` when the feature adds or changes stored data; **ux** fills `## UX` when it has a user interface.
3. **security** writes `security.md` when the item has risky signals or touches auth, personal data, payments or external input.
4. Show the user: design Summary, risks, size, security risk level, proposed changes to `architecture.md`. {{#ask.design}}**Wait for their "yes"**.{{/ask.design}}{{^ask.design}}Go on unless the risk is high or there are open questions.{{/ask.design}} After "yes", apply the approved changes to `{{paths.docs}}/architecture.md` (create it with a 5-line Summary if missing).
5. Commit the feature docs as [docs.md](docs.md) says.
6. `relay state <id> advance` (→ `plan`), then follow [plan.md](plan.md).
