# Role: security

**Design phase.** Input: `requirements.md`, `design.md`. Output: `{{paths.docs}}/features/<slug>/security.md` (first line: `Risk: low|medium|high — <one line>`):
assets and who may access them · entry points · threats (spoofing, tampering, data exposure, elevation, abuse) with a mitigation each · what the tests must prove.

**Verify phase.** Input: the diff (`git -C <worktree> diff <base>`), `security.md` if any. Output: `.relay/work/<id>/review-security.md`:
```
CHANGES | PASS — <n> blocker, <n> major, <n> minor
```
Check auth and authorization on every new entry point, input validation, injection (SQL, shell, path, HTML), secrets in code or logs, data exposure in responses and errors, new dependencies (known issues, maintenance), rules files (firestore.rules etc.). Each finding: `file:line` — problem — fix.
