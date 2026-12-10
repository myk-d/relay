# Tracks

| Track | When | Phases |
|---|---|---|
| quick | small change: ≤ {{tracks.quickMaxFiles}} files, no new entities, API, dependencies or UI flows | plan → build → verify → ship |
| standard | a feature inside the existing architecture | spec → plan → build → verify → ship |
| full | new area, new entities or integrations, architecture change, security-sensitive | discover → design → plan → build → verify → ship |

## Choosing

1. List the files you expect to touch and save the item text to a temp file.
2. `{{relay.cmd}} track <id> --files <a,b,c> --text-file <file>` prints `quick|standard|full — reasons` from cheap signals (file count, risky paths, risky words).
3. Propose the track to the user in one line with the reason{{#tracks.confirm}} and wait for their answer{{/tracks.confirm}}. The user decides; `{{relay.cmd}} state <id> track <track>` records it.

## Not in this version yet

`standard` and `full` phases (spec, discover, design) come in a later Relay release. Until then: for `standard`, write a short spec in the plan (AC, approach, files) and keep the state's track `quick`; for `full`, tell the user the item needs design work first and ask how to proceed.
