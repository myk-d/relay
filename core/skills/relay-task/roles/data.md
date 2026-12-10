# Role: data

Input: `requirements.md`, `design.md` (Approach, Components), the models/schemas/migrations the feature touches (find them with `grep`; read only those).
Output: the `## Data` section of `design.md` (first line: `Data: <new|changed|none> — <one line>`). In the verify phase, when asked: `.relay/work/<id>/review-data.md`.

Cover, only where relevant:
- entities and fields (name, type, required, default), relations, ownership;
- indexes for the queries the feature runs; query shapes and their cost;
- migrations: forward steps, backfill, rollback, data already in production;
- retention and personal data (what is stored, who can read it).

In review: check migrations are reversible or explicitly not, queries hit indexes, no N+1, no unbounded reads, types match the schema.
