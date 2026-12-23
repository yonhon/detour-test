# Implementation rules

Rules to follow when writing or changing detour-test. Before a commit, `jev-lint` checks each change against this file. How the tool works is in `README.md` (English) and `README.ja.md` (Japanese).

## What the tool promises

- **Keep the entry point and the app parts' shape stable.** The parts of an app read only the seven names exported from `src/index.mjs` (`watchPage`, `settle`, `stateOf`, `reloadCheck`, `undoRedo`, `cancelCheck`, `checkApp`), and they are written to the rules at the top of `src/app.mjs`. These two are what a version upgrade must not break. `test/index.test.mjs` guards the list. To add an export or a part, add it to both READMEs ("The app's parts") in the same commit.
- **App parts import only from `"detour-test"`.** Files under `src/` are not exported and change between versions.
- **Keep old records readable.** `replay` and `replay --late` read records written by earlier versions. When you rename a field or a value in records (`runs/*.json`), read the old name where the record is loaded (as `chaos` was `detour` and `fuzz` was `explore`; `readRecords` in `src/run-replay.mjs` and `src/run-timing.mjs`), and keep the rest of the code on the new name.
- **Warn against running on real data, but do not present it as something the tool checks.** The docs tell the user not to run it on a production environment or on data in actual use (README, "Before you use it"), because it changes data and `scenario` and `chaos` send the screen's content to Jev. The tool does not choose or filter what is sent, and the docs say so ("What is sent"). Whether a copy of real data may be sent is for the user to decide. Do not add wording or features that suggest the tool tells real data from made-up data.
- **Never write the API key anywhere.** `TYPESAFE_API_KEY` is read from the environment only (`src/jev.mjs`). Do not put it in output, records, error messages or test fixtures.

## Output and languages

- **Every line the tool prints goes through `t(key, params)`** (`src/i18n.mjs`), with the text in both `src/messages/en.mjs` and `src/messages/ja.mjs`. Add a key to both catalogs in the same commit, with the same type (a string, or a function of the same params). `test/i18n.test.mjs` checks the keys, their types, and that every key used in `src/` exists.
- **Do not call `t` when a module loads.** `detour.mjs` sets the language after the imports, so a message built at load time is always in the default language. In files that have a local variable named `t`, import the function as `msg`.
- **English output has no Japanese, including full-width brackets and commas.** Build brackets and lists with `common.paren` and `common.listSep`, not literal `（）` or `、`. Text that comes from the app (screen text, goal text, milestone names) stays as the app wrote it.
- **The prompts to Jev stay in English whatever the output language** (`src/decide.mjs`).
- **The word for a finding class is "anomaly" (異常) and "note" (記録だけ) in the docs and output.** In code the class is still `"break"` (`KINDS` in `src/invariants.mjs`); records keep only the finding kind, not the class.

## Docs

- **Keep the English and Japanese docs in step.** `README.md` and `README.ja.md`, and `docs/getting-started.md` and `docs/getting-started.ja.md`, say the same things. Change both in the same commit.
- **The READMEs describe the current code only.** Dated results and the history of fixes go to `docs/history.md`; decisions and their reasons to `docs/decisions.md`; the plan up to the first release to `docs/roadmap.md`. Dated reports (`docs/report-*.md`, `trials/*/README.md`) are not updated afterwards, and keep the words of their time.
- **Output examples in the guide come from real runs.** When the output of a command changes, run it again on field_plan's parts and replace the example. Measured times say they are reference values, with the PC they were measured on.
- **Comments in the code are in Japanese, and point to sections of `README.ja.md`.** When you rename a section, update the comments that name it.
- **Examples use made-up data only.** Do not write real people's or real businesses' data in docs, tests or examples.
- **Do not copy code from other projects into the repository.** If third-party code is ever needed, check its license first and credit it in `THIRD_PARTY_NOTICES.md`.

## Checks

- **When you add a command option, add it to `KNOWN` in `src/cli.mjs`, to the usage block of both READMEs, and to the command table in both guides.** An option missing from `KNOWN` stops the command.
- **When you add a finding kind, add it to `KINDS` in `src/invariants.mjs` with its class, and to the tables in both READMEs and both guides.** When it can be planted, add a fault to field_plan's parts and check it with `verify faults`.
- **Check changes that affect how the tool reads screens or chooses steps on the screen structure pages** (`node patterns/check.mjs`; `test/patterns.test.mjs`). A page decided not to fix must keep stopping where decided.
- **When you change how screens are presented to Jev, replay a baseline record before running Jev** (`replay`, which costs nothing), and see at which step paths drift.
- **When you change a calculation file, check before the commit with `node mutation/run.mjs --since HEAD` that its tests notice errors.** The targets are the files in `include` of `mutation/mutator.config.json`, run with Vitest on the tests in `mutation/vitest.config.mjs` (mutator cannot run `node:test`, so those tests import `test` from `test/test-api.mjs`). If a Survived mutant appears where you changed code, add a test; if NoCoverage appears, add a test that reaches that place. In `src/invariants.mjs` this holds only for the functions from `normalize` to `cancelFindings` and from `breakTally` to `breakReport` (`docs/decisions.md`). Record a mutant that gives the same result however it is rewritten with `node mutation/run.mjs accept <key> --reason "reason"`, and only after showing why it is equivalent. Add each run of the whole set to `docs/mutation-runs.md`.
- **Before a commit, run the whole test suite with browser tests** (`npm test` from this repository's folder, with the Node version in `.node-version`). Under another Node version, playwright-core is not found and the browser tests are skipped silently: check that the summary shows `skipped 0`. GitHub Actions runs the same suite on Linux and macOS (`.github/workflows/test.yml`), but nothing runs it on Windows, so do not split the browser tests off.
- **Run Jev (`scenario`, `chaos`) only on made-up data** when checking a change, and set the key only for that run.
- **When a change alters what Jev is shown (how screens are read, the prompts in `src/decide.mjs`), how a step is chosen, or the model (`src/jev.mjs`), take field_plan's Jev baselines with this working copy before it is published.** Run `scenario --runs 3`, `scenario --runs 3 --no-look-around` and `chaos --runs 3` with `node detour.mjs ... --app <field_plan>/tests/detour/app.mjs`, compare them with the current baselines, and add the rows to field_plan's `docs/jev-runs.md` with this repository's commit. field_plan does not run Jev again when it moves to the npm version built from that commit; it checks the version's `gitHead` instead, so publish from the commit the baselines name, or note in the baseline row what changed after it.
