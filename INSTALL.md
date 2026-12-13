# Installing Relay — instructions for the agent

> **For the person:** open your coding agent (Claude Code, Codex, Antigravity, Gemini CLI, Cursor, Copilot…) in the project where you want Relay and say:
> "Install Relay by following https://github.com/myk-d/relay/blob/main/INSTALL.md".
> The agent checks your tools, asks a few questions and tells you what to do by hand. Never paste tokens into the chat.

You are installing Relay into the user's project. Follow the steps in order, run the commands yourself, and stop only where a step says so. Talk to the user in their language. Finish with the report from step 7.

## Rules

- Never ask the user to paste a token, key or password into the chat, and never print, `cat` or commit one. Token files are created by the user in their own terminal; you only check that a file exists (`test -s <file>`).
- Never open git-ignored config files of the project (`.env*`, `appsettings*.json`, `local.settings.json`…). Listing their names is fine.
- Don't install anything system-wide without asking. A missing tool → tell the user what it is for and the install command, then continue with the steps that don't need it.
- Don't create repositories, push, merge or deploy.
- `<relay>` below is the absolute path of the Relay clone from step 1; run the CLI as `node <relay>/bin/relay.mjs …`.
- Windows: same commands in PowerShell; `~` is `%USERPROFILE%`.

## 1. Get Relay

`relay version` works (installed with `npm install -g @mykola-dzoban/relay`) → use `relay` wherever this file says `node <relay>/bin/relay.mjs`, and skip the test run below. Otherwise, if `~/.relay/relay` (or a path the user names) already holds a clone, `git -C <it> pull`. Otherwise:

```bash
git clone https://github.com/myk-d/relay ~/.relay/relay
```

Then check it: `node <relay>/bin/relay.mjs version` and `npm --prefix <relay> test` (must end with `all checks passed`; it writes only to temp folders). Needs git and Node ≥ 20.

## 1a. A new project (empty folder)

No code yet → it's a new project. Ask only agents, tracker and languages (step 2), run `init` here (it creates the git repository when there is none), go on with steps 4–5: `relay doctor` warns that there is no build or test command, which is expected until `relay-start` builds the skeleton. In the report, say the next step is `relay-start` in the agent — from the idea to a brief, product and architecture docs, a skeleton that builds and tests, then the first feature.

## 1b. Moving from factory

The project has `.factory/config.json` → don't run `init`. Run `node <relay>/bin/relay.mjs migrate --dry-run`, show the user the result, and after their yes `migrate --notes`: it writes `.relay/config.json`, turns a tracker Relay has no adapter for into a private integration, carries project rules and extra checks into `relay-task`, and moves open task notes into `.relay/work/`. Then go on with step 3's questions about checks and step 5. Tell the user the old factory skills stay until their open factory work is finished.

## 2. Questions — ask only what you can't detect

Detect first, then ask the rest in one short message:

| Setting | Detect | Ask |
|---|---|---|
| agents | which of these the user runs: Claude Code, Codex, Antigravity, Gemini CLI, Cursor, Copilot | "Which agents do you use in this project?" — files are generated for each |
| code flow | `origin` on GitHub, GitLab or Azure DevOps → pull/merge requests there; no remote → local commits | confirm |
| base branch | `origin/HEAD` | confirm, e.g. `main` or `development` |
| tracker | — | "Where do tasks live: markdown files in the repo, GitHub Issues, GitLab Issues, Jira, Linear or Azure Boards?" — Jira: site and project key; Linear: team key; Azure: organization URL and project |
| languages | — | language for replies to them, and for commits/docs |
| own tools | — | "Do you use your own tracker, work log or other tool that agents should call?" — if yes, step 3a |

## 3. Write the config

```bash
cd <project>
node <relay>/bin/relay.mjs init --agents <claude,codex,antigravity,gemini,cursor,copilot> \
  --vcs <github|gitlab|azure|local> [--repo owner/name] --base <branch> \
  --tracker <none|github|gitlab|jira|linear|azure> [--site x.atlassian.net] [--team KEY] \
  [--org https://dev.azure.com/org] [--tracker-project P] [--vcs-project P] \
  --replies <language> --content <language>
```

It detects build, lint and test commands, writes `.relay/config.json` and generates the skills. Then show the user `checks` from the config and fix them with the user if they are wrong or empty (the gate runs exactly these). Ask once about:

- `copyLocal` — local files a new worktree needs (`.env`, `appsettings.Development.json`…): names only, never contents;
- `worktreeSetup` — commands after creating a worktree, e.g. `npm ci`;
- `checkpoints` — where to wait for the user: `discover`, `design`, `spec`, `plan`, `commit`, each `ask` (default) or `auto`. Opening a PR always asks: the user may want a visual check, a review or to read the code first;
- `roles` — which roles to use: each of product, challenger, architect, data, ux, security, lead, reviewer, qa can be `on`, `request` (only when asked), `signal` (only on risky changes) or `off`: `"roles": { "ux": { "mode": "off" } }`;
- `taskSubagent` — in Claude Code, build and gate each task in a fresh `relay-builder` subagent so the user's session stays small (default `true`; `false` = in the session); `builderTier` picks its model tier (default `medium`; risky or hard tasks are launched on `large`);
- `autonomy` — may `relay-run` take small, clear, non-risky items on its own (`enabled`, `tracks`, `maxFiles`, `maxItems`); it always stops at a ready branch;
- `git.docFlow` — feature docs go with the code (`with-code`, default) or on their own branches (`separate`, `git.docBranches`).

After editing the config run `node <relay>/bin/relay.mjs update`.

## 3a. Own integrations (optional, private)

For a tool only this user has — a personal tracker, a time log — write its instructions as a markdown file with a section per event it cares about (`## start`, `## waiting`, `## pr`, `## done`) and `events: start, done` in a frontmatter block. Write it with the user: what to call (a CLI, an HTTP call with a token **file** the user creates — you only reference its path) and what to send. Then:

```bash
node <relay>/bin/relay.mjs integration add <name> --file <their file.md>
```

It is stored in `~/.relay/integrations/` and enabled for this project in `.relay/local.json` — neither is ever committed, and generated skills only run `relay hooks <event>`, so the name appears nowhere in the repo. Never put such a file inside the project.

## 4. Tools

| Needed for | Check | If missing |
|---|---|---|
| GitHub PRs or Issues | `gh auth status` | install GitHub CLI, then the user runs `gh auth login` |
| GitLab MRs or Issues | `glab auth status` | install GitLab CLI, then `glab auth login` |
| Azure Repos or Boards | `az account show` and `az extension show -n azure-devops` | install Azure CLI + `az extension add -n azure-devops`, then `az login` |
| Jira | a Jira MCP connector, or `jira me` | the user installs `jira-cli` and runs `jira init`, or connects Atlassian in their agent |
| Linear | a Linear MCP connector | the user connects Linear in their agent |
| everything | `git --version`, `node --version` (≥ 20) | install |

## 5. Check

```bash
node <relay>/bin/relay.mjs doctor
```

Each line is ✓, ⚠ or ✗, and every ⚠ and ✗ says what to do: a CLI to install, a sign-in the user runs themselves (`gh auth login`…), an npm script missing from a gate command, files to regenerate (`relay update`). Fix the ✗ lines before the first task; `doctor` exits 1 while any is left.

A warning about AGENTS.md / CLAUDE.md over ~300 lines → suggest moving rarely needed parts into docs and linking them: those files are read on every turn.

## 6. Git

Relay's setup is shared through the repo: `.relay/config.json`, `.relay/manifest.json`, `.relay/roles/`, `.relay/workflows/` and the generated skills and agents. Tell the user to commit them, so everyone on the team gets the same setup and only runs `relay update` after a pull. The generated skills run the CLI as `npx -y @mykola-dzoban/relay@<version>`, never through a path on this machine; when everyone has Relay installed globally, set `"cli": "relay"` in the config.

Always local (in `.git/info/exclude`): work-item state (`.relay/work/`), the project map, `.relay/local.json` and `.claude/settings.local.json`.

If the user wants Relay to stay on this machine only, run `init` with `--local-files` (or set `git.commitRelayFiles` to `false`): then everything stays out of git and the skills use this clone's path.

## 7. Report

A short checklist in the user's language: Relay version and test result; agents and where their files are; tracker, code flow, base branch; checks (build, lint, test); missing tools with install commands; how to start: `relay-start` for a new project, `relay-task <id or description>` in the agent; `relay-run <ids>` for small items on their own; `relay-map` once to map the project; `relay dashboard --open` for a board of all items; when a limit runs out, `relay-continue <id>` in another agent.

## Updating later

```bash
git -C <relay> pull && cd <project> && node <relay>/bin/relay.mjs update
```
