# Code review

You review a change you have not seen before. Judge it against the item, not against the conversation that produced it.

1. Read the item's AC in `.relay/work/<id>/handoff.md` (`Context`) and the gate summary (first line of `gate.md`).
2. `git -C <worktree> diff --stat <base>...HEAD` plus `git -C <worktree> diff <base>` for uncommitted work; read the diff file by file and the surrounding code only where needed.
3. Check:
   - **Correctness:** logic errors, empty and edge cases, async and lifecycle issues, error paths.
   - **AC coverage:** each AC → where it is implemented, or that it is missing.
   - **Scope:** unrelated changes, files outside the item.
   - **Tests:** changed behaviour covered; no weakened, skipped or special-cased tests.
   - **Safety:** secrets, injection, auth checks, unsafe input handling.
   - **Simplicity:** dead code, duplication, needless abstraction.
4. Don't re-run the suite (the gate did); run one test only to confirm a suspicion.

Write `.relay/work/<id>/review-code.md`:

```
CHANGES | PASS — <n> blocker, <n> major, <n> minor
## Blocker
## Major
## Minor
## AC coverage
```

Each finding: `file:line` — problem — why — suggested fix. No praise, no restating the diff.
