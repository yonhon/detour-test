# Decisions

Decisions about detour-test that hold beyond the release work, and the reasons for them. When a decision changes, rewrite its entry, and say when and why it changed. Exceptions to `AGENTS.md` that the owner accepted are recorded here too. The plan and progress up to the first release are in `docs/roadmap.md` (Japanese).

## License and third-party code

- **MIT**, copyright holder `yonhon` (the GitHub name). `THIRD_PARTY_NOTICES.md` is written in English only. (2026-12-16)
- **No code from Actual Budget or Grocy.** The patches that contained Actual's code (`trials/actual/patches/`) were removed in 6dd97ed, together with the faults planted in Actual; check sensitivity is now measured with field_plan's faults. Grocy is only run from its Docker image locally. The history stays public as it is: `THIRD_PARTY_NOTICES.md` says that earlier commits contain Actual's code, with Actual's MIT notice. Copies of the patches are kept outside the repository. (2026-12-16)

## Distribution

- **Published on GitHub and npm, under the npm name `detour-test`** (not registered on npm when checked on 2026-12-16).
- **Every npm version also has a git tag `v<version>` and a GitHub release**, on the commit npm built it from (its `gitHead`), with notes on what changed for users. The GitHub page then shows the same versions as npm. v0.1.1 was the first; v0.1.0 was tagged and released afterwards, on 4faea31. (2026-12-17)
- **Node 24 or later** (`engines` is `>=24`; only Node 24 has been tested. Lower it once an older version is confirmed to work). **`playwright-core` is a peer dependency, `^1.65.0`** (1.65.0 and 1.66.0 tested). The browser is the installed Google Chrome.
- **One entry point** (`src/index.mjs`), exporting only `watchPage`, `settle`, `stateOf`, `reloadCheck`, `undoRedo`, `cancelCheck` and `checkApp`. What a version upgrade keeps stable is this list and the rules for app parts (top of `src/app.mjs`). Add to it when something is missing. (2026-12-16)
- **The parts used while developing on other apps (`trials/`) are not in the repository.** They were development examples (Actual Budget, Grocy), not the form for real use, and nothing ran them any more. Since 2026-12-17 they are ignored by git and kept only locally; they, and their trial records (`trials/*/README.md`), can be read at commit 49be8ff. The parts and goals for testing field_plan live in field_plan's repository (`tests/detour/`), and field_plan owns them. (2026-12-16, 2026-12-17)

## Mutation testing

- **Mutation testing uses mizchi/mutator, installed only in `mutation/`**, the same layout and version as field_plan (0.5.7 with Vitest 5.1.1), so the published package does not depend on it. Its targets are calculation files whose tests need no browser (`include` in `mutation/mutator.config.json`). Files that mix browser steps with calculation (`run-*.mjs`, `timing.mjs`, `act.mjs` and the like) are left out: mutating them is slow and tells little. (2026-12-17)
- **The tests it uses run under both `node --test` and Vitest.** mutator 0.5.9 (2026-12-15) runs only Vitest, Vite+, Jest, Bun and Playwright, not `node:test`, because it needs to rewrite code while the runner loads it. Those tests import `test` from `test/test-api.mjs`, which hands over Vitest's when `VITEST` is set and `node:test`'s otherwise. If mutator comes to run `node:test`, drop the shim. (2026-12-17)
- **`src/invariants.mjs` is held to it only in its report calculation**: `normalize`, `diffSnapshots`, `treeDiff`, `undoFindings`, `reloadFindings`, `cancelFindings`, `breakTally`, `stackOf` and `breakReport`. mutator cannot pick functions, so the whole file is mutated, and the survivors in the rest (the page watchers and the checks they call) are left: they are driven by browser events and fakes, where mutants tell little. (2026-12-17)

## Continuous integration

- **GitHub Actions runs `npm test` on Linux and macOS** (`ubuntu-26.04`, `macos-26`) on every push to main and every pull request, and fails unless the summary shows `skipped 0`, so a missing playwright-core or Chrome cannot pass silently. Windows is the development machine and is checked by hand before each commit. The first run (2026-12-17) passed all 198 tests on both, about 3 minutes on Linux and 5 on macOS. (2026-12-17)
- **A push or pull request that changes only Markdown files or `docs/` does not run the tests** (`paths-ignore` in `.github/workflows/test.yml`). The tests read none of those files, so such a change cannot change the result, while a macOS runner that is not acquired fails the run and turns the README badge to failing, as on 2026-12-22 for a README-only commit. A change that also touches any other file runs as before. If a test comes to read a Markdown file or something under `docs/`, take that path out of `paths-ignore`. (2026-12-23)
- **The runner images are pinned to a version** (`ubuntu-26.04`, `macos-26`, the images `-latest` pointed to on 2026-12-18), so that a failure is not a silent change of OS, as with the Jev model. Move them by hand before GitHub retires an image. Pinning does not shorten the wait for a macOS runner: every standard macOS label shares the same arm64 runners, and when GitHub reports that the job was not acquired, rerun the failed job. (2026-12-18)
- **jev-lint, Jev runs and mutation testing stay out of CI.** The first two need the TypeSafe key, which is not stored on GitHub; mutation testing takes long and is run when a calculation file changes. (2026-12-17)
- **A test with nothing to check where it runs passes instead of skipping** (the `trials/` test in `test/index.test.mjs`), so `skipped 0` keeps meaning that no browser test was skipped. (2026-12-17)

## Speed and waiting

- **`scenario`, `chaos` and `replay` wait for the requests a step started, not for a longer fixed time.** Watching only the screen for 750 milliseconds waits too long on an app that responds at once and not long enough on a slow one that shows nothing meanwhile. When the requests are done and the screen has not changed, the second wait before choosing the next step is skipped; on field_plan it never saw a change in 113 steps and took half the time. The 750 milliseconds stay. `fuzz` and `replay --late` do not wait for requests, because acting before the response is what they try. (2026-12-23)
- **Runs go one at a time unless `--jobs` says otherwise.** The tool cannot tell whether an app's runs share data, and runs that change each other's data give wrong results without an error. The number is not kept in the record's `options`, as it does not change the results: on field_plan, 28 replayed runs gave the same screens with one job and four. (2026-12-23)

## TypeSafe and what is sent

- **Each user runs Jev with their own key and contract.** Distributing a public tool used this way is not explicitly forbidden by TypeSafe's Master Customer Agreement, and tools of the same shape (jev-lint and others) are public. TypeSafe was not asked; if TypeSafe states a different view, follow it. (2026-12-16)
- **The docs say what is sent, and leave the choice to the user.** `scenario` and `chaos` send the screen's content; the tool does not choose it and does not tell real data from made-up data; which app, account and data to run on is for the user to decide against their agreements and their TypeSafe contract. Changed on 2026-12-16 from "use it on made-up data only", which could be mistaken for a feature of the tool.
- **Changes that alter Jev's behaviour are checked once, here, before they are published.** What Jev is shown, how a step is chosen and the model are checked by running field_plan's parts with the working copy, and those runs become field_plan's baselines (rows in field_plan's `docs/jev-runs.md`). When field_plan moves to the npm version, it checks only the package (`verify goals`, `verify faults`, `replay`, its end-to-end run) and matches the version to the baseline commit by `gitHead`. Before this, the same hour-long Jev check ran twice for one change. (2026-12-18)
- **Jev is pinned to `jev-1.16.0`, TypeSafe's first long-term support model** (at least 24 months, with 12 months' notice before it is retired), not an alias such as `jev-latest`, whose target moves. The tool measures the UI with a fixed subject, so the subject must not change under the user; results from different models are not compared. Moved from `jev-1.14.0`, which TypeSafe announced would be retired. The cost estimate uses the standard input price ($0.042 per million tokens; output is free), not the launch discount that runs to the end of 2026. (2026-12-18)

## Languages

- **English is the main language.** `README.md`, `docs/getting-started.md`, `docs/decisions.md`, `AGENTS.md` and `CLAUDE.md` are in English. The Japanese docs are `README.ja.md` and `docs/getting-started.ja.md`; each points to its English counterpart, and the two pairs are changed together. (2026-12-17)
- **Development records stay in Japanese**: `docs/history.md`, `docs/roadmap.md`, `docs/report-*.md`, and the comments in the code. Comments point to sections of `README.ja.md`. (2026-12-17)
- **Output is English or Japanese** (`--lang`, then `DETOUR_LANG`, then the OS language), from the catalogs `src/messages/en.mjs` and `ja.mjs`. The prompts to Jev are always English. (2026-12-16)
- **Findings are called anomalies (異常) and notes (記録だけ).** What is planted, or the real defect, is a fault (不具合). In code the class is still `"break"` (`KINDS`, `isBreak`); records keep only the finding kind, not the class, so renaming it would not affect records. (2026-12-17; the Japanese word was 壊れ until 2026-12-16, and dated documents keep it.)
