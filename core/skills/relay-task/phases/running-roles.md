# Running a role

Roles in this project: {{#each roleList}}`{{name}}` ({{mode}}){{^last}}, {{/last}}{{/each}}. `on` = runs in its phase; `request` = only when the user asks; `signal` = when the item has risky signals or the user asks; `off` = never.

{{#subagents}}**Here:** launch the `relay-<role>` subagent. Prompt with identifiers only, e.g. `Item <id>. Feature <slug>. Docs {{paths.docs}}/features/<slug>/. Worktree <path>. Base <base>. Work <the files path relay state <id> get prints>.` It writes its file and replies with one line. Wait for it in the same turn when your tool can (not in the background): a background role costs an extra turn of this session. Two independent roles at once → launch both in one message. Don't paste documents into the prompt: it reads them itself.

**Several items of one story** ready for the same check in this session (built side by side or one on another) → one `reviewer` and one `qa` for all of them, not one each: the prompt lists `Item <id>. Worktree <path>. Base <base>. Work <…>.` per item. Items of different stories get their own.
{{/subagents}}{{^subagents}}**Here (no subagents):** do the role yourself: read `roles/<role>.md` (next to this skill), read only its inputs, write its output, then continue. Keep your own reasoning out of the file: write it as a reviewer who has not seen the conversation would.
{{/subagents}}
**seo** (on request): for an item about SEO ("SEO of the site"), run it before the plan: its findings are the plan. In verify, only when the user asks for an SEO review.

**UI extras** (cards in `extras/` next to this skill), only for an item that changes screens or components, or when the user asks for one: `ui-research` → ux, for a new screen or pattern; `motion` → ux and reviewer, when it animates or has gestures; `break-ui` → qa; `mobile-web` → reviewer, for a web app used on phones; `visual` → the developer, reviewer and qa, for any change to how a screen looks (qa does its browser check). Add `Extras: <names>.` to the role's prompt{{^subagents}}, or read them yourself with the role{{/subagents}}. Never for other items: each card costs tokens.

After a role: read the first line of its file, not the whole file, unless the next step needs it.
