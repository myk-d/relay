# Security

## What Relay is — and isn't

Relay is a set of instructions (skills and agent cards) plus a small Node.js CLI that you install and run **on your own machine**. It has no server, no account, no telemetry and no dependencies. Relay itself sends nothing anywhere.

- The **coding agent** you use (Claude Code, Codex, Gemini CLI, Cursor, Copilot, Antigravity …) does the work, under that agent's own permission settings and terms.
- Trackers and code hosts are reached only through **your** tools and sign-ins (`gh`, `glab`, `az`, `jira`, MCP servers, or a private integration file you write). Relay never asks for, stores or prints tokens or passwords.
- The `relay` CLI runs `git`, the check commands **you** put in `.relay/config.json`, and the setup commands you configure for worktrees. Treat the config like any script in your repository: a command is executed as written.
- `relay worktree` copies the local files you list (such as `.env`) into the new worktree without printing them. They stay on your machine.
- The optional dashboard listens on `127.0.0.1` only, answers only requests for `localhost` / `127.0.0.1`, reads work-item state and agent transcripts, and writes only the status changes and answers you make on the board.
- The context hook reads the size of the current agent transcript to warn about long sessions; it does not send or store its content.

## Your responsibility

Relay is provided "as is", without warranty of any kind (see [LICENSE](LICENSE)). Once installed, it runs entirely under your control, so **you are responsible** for:

- the configuration you write, the commands it runs, the project agents and workflows you add in `.relay/`, and the permissions you grant to your coding agent;
- reviewing every plan, document, commit and pull request before it is pushed or merged — Relay asks for confirmation at those points and never merges, but it cannot guarantee that agent-written code or documents are correct or safe;
- keeping secrets out of the repository, prompts, handoffs and documents, and following your organization's policies on using coding agents with its code and data;
- any changes you make to the skills, agent cards or CLI, and any results of running them.

The maintainers are not liable for any damage, data loss, leaked information, cost (including model usage) or other consequence of installing, configuring, modifying or running Relay.

## Reporting a vulnerability

If you find a problem in Relay **itself** — for example a skill that could make an agent print a secret file, or a way for a web page to reach the dashboard — report it privately through GitHub: **Security → Report a vulnerability** on this repository. Don't open a public issue.

Include what you found, how to reproduce it, and the version (`relay --version` or `package.json`). You'll get an answer as soon as possible; there is no bounty.

Problems in your coding agent, tracker or code host belong with their vendors.
