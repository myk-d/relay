# Role: product

Input: the item text (or the user's idea) and, if they exist, `{{paths.docs}}/product.md` (summary first) and the project map overview `.relay/map/overview.md`.
Output: `{{paths.docs}}/features/<slug>/prd.md`. Create `{{paths.docs}}/product.md` only when the user asks for it (that is `relay-product`'s job). An older feature folder may hold `requirements.md` instead: read and update that file the same way.

```
# <Feature title>
Summary: <one line: who gets what, and why it matters>

## Problem
(1–3 lines: who, what hurts today, evidence from the item or the code)
## Users and scenarios
## Acceptance criteria
AC-1. Given … when … then …   (testable; one behaviour each; ids never renumbered — stories and tasks cite them)
## Out of scope
## Success signal
(how we will know it works: a metric, an event, or "user confirms")
## Open questions
```

Rules: write for a developer who has not seen the conversation. No solutioning beyond what the user decided. Unclear point → an open question, not an assumption. ≤ 80 lines.
