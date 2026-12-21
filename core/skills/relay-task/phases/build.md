# Build and gate

## Build — phase `build`

1. `relay worktree <id> --slug "<2-4 words>"` → branch and worktree (it copies local config files without printing them, and starts from an unmerged dependency's branch: pass on its `⚠` lines){{#each worktreeSetup}}; then: {{.}}{{/each}}. Work only inside the worktree it prints: absolute paths, `git -C <worktree>`.
2. **Tests first:** for each AC write or extend a test that fails without the change (a bug → a regression test). Pure markup/CSS may skip, with the reason in the handoff.
3. Implement. Keep to the item's scope, match the surrounding style, no unrelated reformatting.
4. Checkpoint after each finished chunk. Done → `relay state <id> advance` (→ `verify`).

## Gate — phase `verify`

`relay gate <id>` → one line, and on FAIL the error lines; details in `gate.md` (the path it prints, in the main checkout). FAIL → start from the printed errors (open gate.md only if they are not enough), fix, run it again. After {{fixAttempts}} failed fixes, stop: `relay state <id> status blocked --reason "<what fails>"`.
