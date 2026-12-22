# Contributing

Thanks for wanting to help. Issues, ideas and pull requests are welcome.

## Before you start

- **Bugs and ideas:** open an issue with what you did, what you expected and what happened (coding agent, tracker, code host, `relay --version`). Never paste tokens, `.env` contents, private tracker items or private code.
- **Security problems:** don't open an issue — see [SECURITY.md](SECURITY.md).
- **Bigger changes** (a new command, a phase, a document format, a change to the method in [docs/method.md](docs/method.md)): describe them in an issue and wait for a reply before writing the code, so your time isn't wasted.

## Making a change

1. Fork the repository and create a branch from `main` (`fix/…`, `feat/…`, `docs/…`).
2. Keep it small and focused: one change per pull request.
3. Run the tests: `npm test` (Node.js 20+, no install needed). CI runs them on Node 20, 22 and 24.
   A change to skills or roles: also `npm run e2e -- --runs 2`, before and after, with `--compare test/e2e/results/<before>.json`. It runs Claude Code on a demo project (about $2 a scenario) and shows whether the change saves tokens and still passes. `*-bare` scenarios (`handoff-bare`, `answer-bare`) run only by name: the same task without Relay, as a baseline; a miss there is reported, not a failure.
4. Open a pull request to `main`: what changed, why, and — if it touches a skill or an agent card — how you tried it with a real coding agent.

Only the maintainer merges pull requests and pushes to `main`, `development`, `staging` and `production`. Review threads have to be resolved before a merge.

## Guidelines

- **No dependencies.** The CLI and the dashboard use only Node.js built-ins.
- **Tokens are the budget.** Every line of a skill or an agent card is read on every run: keep skills short and concrete, agent cards ≤ 40 lines with no personas, documents opening with a `Summary:` line. Mechanics (state, gates, counting, git) belong in the CLI, not in prompts.
- **Agent-neutral.** Skills are rendered for Claude Code and for every agent that reads `.agents/skills`. Anything Claude-only (subagents, models) goes inside `{{#subagents}}…{{/subagents}}`.
- **Never weaken the safety rules:** the user's yes before a plan, a commit and a pull request; never merging; never reading or printing secret files; the tracker as the source of truth for status.
- **Adapters are single files:** a tracker in `adapters/trackers/<name>/tracker.md`, a code host in `adapters/vcs/<name>/vcs.md`, covered by `npm test`.
- Code, docs and commit messages in English. Commits: `type: summary` (`feat`, `fix`, `refactor`, `docs`, `test`, `chore`).
- Update [README.md](README.md) and [docs/method.md](docs/method.md) when you change commands, phases or config fields.

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
