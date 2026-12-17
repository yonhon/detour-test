# detour-test

- Before writing or changing code, read `AGENTS.md` (the implementation rules) and follow it.
- After changing code, even when not committing, run `npm test` from this repository's folder with the Node version in `.node-version`, and check that the summary shows `skipped 0` (under another Node version, the browser tests are skipped silently).
- When changing a calculation file (`include` in `mutation/mutator.config.json`), also run `node mutation/run.mjs --since HEAD` before the commit (`AGENTS.md`, "Checks"). Install it once with `npm --prefix mutation ci`.
- When adding or changing output text, change both `src/messages/en.mjs` and `src/messages/ja.mjs`.
- When changing the README or the guide, change both the English (`README.md`, `docs/getting-started.md`) and the Japanese (`README.ja.md`, `docs/getting-started.ja.md`).
- Before a commit, `git add` the changes and run `npx -y jev-lint@0.10.0 commits --staged` to check them against `AGENTS.md` (needs the environment variable `TYPESAFE_API_KEY`). Check each finding, and fix it if it is right.
- When running Jev (`scenario`, `chaos`) to check a change, run it only on made-up data (such as field_plan's `tests/detour/`).
- Each npm release gets a GitHub release too: after the owner publishes a version to npm, tag the commit it was built from (`npm view detour-test@<version> gitHead`) as `v<version>`, push the tag, and create the GitHub release with notes on what changed for users since the previous version (`docs/decisions.md`, "Distribution").
- Decisions and their reasons are in `docs/decisions.md`. The plan and progress up to the first release are in `docs/roadmap.md`; update it when a stage moves on.

## Requests and proposals that affect quality

Following the rules is not the goal in itself. This is an agreement to keep quality from slipping through an accumulation of small requests. Revise it when needed.

- When a request, or your own proposal, departs from `AGENTS.md` or from how the rest is built in a way that affects maintenance or consistency, say so in a sentence before starting: what it departs from, what goes wrong if it goes ahead as is, and a short alternative. Do the same when you want to take another way than the one requested.
- Go ahead without asking on small departures that do not matter, and mention them in the report at the end.
- Read `AGENTS.md` before proposing code changes too.
- When the owner accepts an exception, record the reason in `docs/decisions.md`.
