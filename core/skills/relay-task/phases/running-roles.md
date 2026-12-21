# Running a role

Roles in this project: {{#each roleList}}`{{name}}` ({{mode}}){{^last}}, {{/last}}{{/each}}. `on` = runs in its phase; `request` = only when the user asks; `signal` = when the item has risky signals or the user asks; `off` = never.

{{#subagents}}**Here:** launch the `relay-<role>` subagent. Prompt with identifiers only, e.g. `Item <id>. Feature <slug>. Docs {{paths.docs}}/features/<slug>/. Worktree <path>. Base <base>. Work <the files path relay state <id> get prints>.` It writes its file and replies with one line. Wait for it in the same turn when your tool can (not in the background): a background role costs an extra turn of this session. Two independent roles at once → launch both in one message. Don't paste documents into the prompt: it reads them itself.

**Several items of one story** ready for the same check in this session (built side by side or one on another) → one `reviewer` and one `qa` for all of them, not one each: the prompt lists `Item <id>. Worktree <path>. Base <base>. Work <…>.` per item. Items of different stories get their own.
{{/subagents}}{{^subagents}}**Here (no subagents):** do the role yourself: read `roles/<role>.md` (next to this skill), read only its inputs, write its output, then continue. Keep your own reasoning out of the file: write it as a reviewer who has not seen the conversation would.
{{/subagents}}
After a role: read the first line of its file, not the whole file, unless the next step needs it.
