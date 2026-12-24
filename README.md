# detour-test

[日本語](README.ja.md) [![test](https://github.com/yonhon/detour-test/actions/workflows/test.yml/badge.svg)](https://github.com/yonhon/detour-test/actions/workflows/test.yml)

Version 0.5.0.

A test tool that finds bugs in web apps by using them the way a person does. It shows an AI user (TypeSafe's Jev) only the screen and sends it toward a goal, catches failures deep along the path, and counts how it gets lost to measure how hard the UI is to follow. A goal-less fuzzer that clicks fast (`fuzz`) and a check that shifts when the app's responses arrive (`replay --late`) look for anomalies that come from orders and speeds people do not usually use. Each anomaly found is shrunk to the steps it needs, then sorted by whether it also happens at human speed.

New users start with [docs/getting-started.md](docs/getting-started.md): what to prepare, a walk-through on field_plan, how to write the parts for your own app, and how to read the results.

![How detour-test works](docs/images/how-it-works-light.en.svg)

How `scenario` and `chaos` run, with field_plan as the example. In `chaos`, some steps are detours instead of Jev's choice. Jev is also given the app's description and the places found by looking around before the start. Each app writes its own judge, which can also look at the screen. A run can also end without reaching the goal, at the step limit or when it gets stuck, for example. Commands that do not call Jev need playwright-core too, except `compare`.

## Before you use it

**Do not run it on a production environment or on data in actual use.** Use it in a test environment or with a test account, filled with made-up data.

- **It changes data.** Every command except `compare`, including the `verify` checks, really operates the app: it types, saves, and may press delete buttons. The tool does not restore the data it changed.
- **It sends the screen's content to an outside service.** On every step, `scenario` and `chaos` send the data shown on screen and the values typed to Jev (TypeSafe's service). When you use a copy of real data, too, check that it may be sent, against your agreements with the data's owners and your contract with TypeSafe.

The tool does not tell whether data is real, and does not stop you from running it.

## What it does

Testing the app:

| Command | Jev | Finds |
|---|---|---|
| `scenario` | yes | Anomalies deep along the path, and confusing UI. Sends Jev toward a goal and, deep along the path a person takes, catches failures the app reports on screen and anomalies. Counts whether it reached the goal, the steps, lostness and steps that did nothing |
| `chaos` | yes | Anomalies after detours. Mixes detours (reload, undo then redo, open a dialog and cancel, random steps) into Jev's way to the goal, and checks them with checks that need no knowledge of the app |
| `fuzz` | no | Anomalies from orders and values people do not use. Clicks random steps fast, without a goal, to search widely. Each anomaly found is shrunk to the steps it needs |
| `replay --late` | no | Anomalies from response timing. On a recorded path, holds responses back or reorders them, so the races of a slow connection or a fast clicker happen every time |
| `replay` | no | Repeats a recorded run with the same steps (to reproduce a finding, and to check after a fix) |

The three app tests (`scenario`, `chaos`, `fuzz`) are ordered by how much disorder they mix into the way to a goal (none, some, all). The base is `scenario`, where Jev takes the path a person takes and goes deeper than random steps reach.

![Three ways to test: scenario, chaos and fuzz](docs/images/three-ways-light.en.svg)

A detour does not always change the path: a reload, for example, usually comes back to the same screen.

Checking before a run (none of these calls Jev):

| Command | Checks |
|---|---|
| `verify fit` | A survey. Whether the tool fits the app (before spending on Jev) |
| `verify goals` | Whether each goal's "reached" judge is neither too loose nor too strict |
| `verify faults` | Whether the anomaly checks really report faults planted in the app |

Findings are either anomalies or notes. An anomaly is a strong suspicion of a bug; a person checks it and decides that it is a bug. A note (a console error, for example) is not necessarily a bug.

## The name

Named after the detour task in animal cognition research (a reward is put behind a transparent wall, and the test is whether the animal goes around when it cannot go straight). There the wall is fixed to measure the animal; here the subject (Jev) is fixed to measure the wall (the UI). A detour also has a second meaning here: mixing detours into the way to a goal produces orders that going straight never takes, and that is where some anomalies are (`chaos`).

- [Kabadayi, Bobrowicz & Osvath 2018, The detour paradigm in animal cognition (Animal Cognition)](https://link.springer.com/doi/10.1007/s10071-017-1152-0)

## Install

Install it as a dev dependency in the repository of the app to test.

```
npm install --save-dev detour-test playwright-core
```

- Node 24 or later. The browser is the installed Google Chrome (no `playwright install` needed).
- playwright-core is taken from where detour-test is installed, or from Node's global folder (`npm install -g playwright-core`). If it is elsewhere, point `DETOUR_PLAYWRIGHT` at its folder; if Chrome is not found, point `DETOUR_CHROME` at its executable.
- The commands that call Jev (`scenario`, `chaos`) need a TypeSafe API key (environment variable `TYPESAFE_API_KEY`). They use the model `jev-1.16.0` (a long-term support model), fixed so that results stay comparable.

field_plan (an app for farm field plans and work records) has no `package.json` at its top, so it installs detour-test in `tests/detour/`, next to its parts (`npm install --prefix tests/detour`). The examples in this README run field_plan's parts.

## What is sent

On every step, `scenario` and `chaos` send the screen's accessibility tree and text (including the data shown on screen and the values typed) to Jev (TypeSafe's service). The tool does not choose what is sent (for the data to run on, see "Before you use it" above). Jev is used with the user's own key and contract. Pass the key once in the environment; do not write it into a repository or a record.

The other commands do not call Jev, and the tool sends nothing out.

## Usage

There is one command, `detour`; the first word picks what to do. Pass the app's parts (`app.mjs`) with `--app` (`compare` reads only records and needs none). Records and screenshots go to `runs/` next to that `app.mjs`.

```
npx detour scenario       --app tests/detour/app.mjs [--goals g1,g2] [--runs 1] [--steps 15] [--seed 1] [--no-look-around] [--drivers jev,random] [--baseline-runs N] [--jobs 1]
npx detour chaos          --app tests/detour/app.mjs [--goals g1,g2] [--runs 1] [--steps 15] [--seed 1] [--detour-rate 0.3] [--fault NAME] [--jobs 1]
npx detour scenario       --app tests/detour/app.mjs --resume tests/detour/runs/<record>.json [--jobs 1]
npx detour fuzz           --app tests/detour/app.mjs [--minutes 10] [--settled-minutes 2] [--seed 1] [--shrink 20]
npx detour replay         --app tests/detour/app.mjs tests/detour/runs/<record>.json --late [--forms late-response,reversed] [--all] [--each]
npx detour replay         --app tests/detour/app.mjs tests/detour/runs/<record>.json [--goals g2] [--only 1] [--drivers jev] [--fault NAME] [--force] [--jobs 1]
npx detour verify fit     --app tests/detour/app.mjs [--runs 5] [--steps 15] [--seed 1] [--checks 30]
npx detour verify goals   --app tests/detour/app.mjs [--goals g1,g2] [--jobs 1]
npx detour verify faults  --app tests/detour/app.mjs [--faults reload-data,undo-wrong]
npx detour compare        tests/detour/runs/<baseline>.json tests/detour/runs/<new>.json [--goals g1,g2] [--drivers jev]
```

- For a new app, run `verify fit` (the survey), then write goals and run `verify goals`, then Jev (`scenario`, `chaos`). `fuzz` can run any time after the survey. The order is explained in section 4.5 of [docs/getting-started.md](docs/getting-started.md).
- An option the command does not use stops it with a list of the ones it takes.
- `detour --help` (or `-h`) lists the commands. With no arguments the same list goes to standard error. A mistake in the command line (an unknown command or option, no `--app`, no app at that path) stops with one line and exit code 2; an error in the app's parts or during a run shows its stack.
- When there are anomalies or judge findings, `fuzz`, `replay --late`, `verify goals` and `verify faults` exit with code 1 (so they can go in an end-to-end test; see field_plan's `tests/e2e/fuzz.test.mjs`).
- `--jobs N` (`scenario`, `chaos`, `replay`, `verify goals`; 1 by default) does N runs at the same time, each in a browser context of its own; the look-around uses it too. The steps shown to Jev and the order of the record do not change. Use it only when `fresh` gives every run data of its own: in an app whose runs share a server or a database, they would change each other's data. When Jev refuses a request (out of credits, for example), no new run starts and the ones under way finish. `fuzz` and `replay --late` depend on timing and always go one at a time.
- `scenario`, `chaos` and `replay` wait after each step until the requests the step started have finished and the screen has not changed for 750 milliseconds, for at most 8 seconds. A step whose requests had not finished by then is marked `pending` in the record; an address that runs out the wait twice in a run (polling, a response that never ends) is no longer waited for in that run. Images, fonts and event streams are not waited for, and a delay that is not a request (a timer) cannot be seen. `fuzz` and `replay --late` do not wait for requests, because acting before the response is what they try.
- `--latency` (milliseconds) adds delay to the network (`scenario`, `chaos`, `replay`; it is kept in the record, and a replay uses the same delay).

### Output language

English or Japanese. Choose with `--lang en` or `--lang ja`; otherwise the environment variable `DETOUR_LANG` (`en`, `ja`); otherwise the OS language (Japanese if Japanese, English otherwise).

- The prompts to Jev are in English whatever the output language.
- Finding details in records (`runs/*.json`) stay in the language of the run. Replays compare finding kinds, so a record taken in either language can be replayed.

## The app's parts

In `app.mjs`, export the app's parts as one object with `export default`. The rules are at the top of `src/app.mjs`; if the shape is wrong, the command lists the missing parts and stops. Section 4 of [docs/getting-started.md](docs/getting-started.md) shows how to write them, and field_plan's [`tests/detour/app.mjs`](https://github.com/yonhon/field_plan/blob/main/tests/detour/app.mjs) is an example with every part.

| Part | Required | What it is |
|---|---|---|
| `name` | yes | The app's name. Kept in records, so a replay does not take another app's record by mistake |
| `description` | yes | The app's description given to Jev (one sentence, in English) |
| `goals` | yes | Goals (text, input values, the reached judge, the steps that check the judge). See "Goals and judges" below |
| `fresh(browser, { fault, data })` | yes | Opens the first screen in a new context. Returns `{ context, page, watcher }`; create `watcher` with `watchPage(page)` right after creating the page. `data` is the data `fuzz` carries over (passed only when there is `dump`). If login is needed, do it here (keep passwords out of the repository). For `--jobs`, it must work when called several times at once, and give each run data of its own |
| `ready(page, { timeout, soft })` | yes | Waits until the screen is complete. With `soft`, does not throw when the wait runs out (after a reload) |
| `snapshot(page)` | no | A copy of the data (`{ table: rows }`, or `null` if unreadable). Without it, the data checks (whether reload, undo or cancel change data) are skipped, and the summary says so |
| `dump(page)` | no | Returns all the app's data as one string. With it, `fuzz` keeps going with the data from the end of the previous segment even after reopening (reaching anomalies that come from data piling up) |
| `undo` | no | The undo and redo keys (`{ undo: "Control+z", redo: "Control+y" }`). Not used without `snapshot` |
| `version()` | no | The app's version (a git commit, for example). Kept in records; a replay warns when it differs. `scenario` and `chaos` read it again after each run, and `fuzz` after each segment: when it changed, they say so and mark the run (`versionChanged`), since the later runs test a different app. Include uncommitted changes (a hash of the diff, for example) to catch edits made during a run. It is called often, so keep it quick |
| `failureText` | no | A regular expression matching the text the app shows to report a failure. Counted as an anomaly (`app-error`) when it newly appears on screen. Leave out text that always appears for reasons outside the app |
| `resets` | no | `true` if `fresh` resets the data to its initial state every time it opens. Only then do `scenario` and `chaos` look around before starting (it presses every element on the first screen, so in an app that cannot reset it may change real data) |
| `launch()` | no | To change how the browser starts. Without it, playwright-core and the installed Chrome are found and started |
| `apiOrigins()` | no | The origins of APIs that are not the screen's origin. `replay --late` also holds back requests to these |
| `faults`, `faultsReady(page)` | no | How to plant faults, and whether the planting took (`verify faults`; see "Check sensitivity" below) |

The parts read from the tool only the seven names in its entry point (`import … from "detour-test"`; `src/index.mjs`): `watchPage` (required); `settle`, `stateOf`, `reloadCheck`, `undoRedo` and `cancelCheck` for writing fault steps; and `checkApp`, to check the parts' shape in your own tests. Files inside the tool (`src/` and the rest) change between versions.

Once the parts are written, run the survey with `verify fit`, write goals and pass `verify goals`, then run Jev. Before starting, check that each run starts from the same state (nothing left over from the previous run), that the data may change, and that the content may be sent to Jev (see "Before you use it" above).

## Goals and judges

A goal is the text given to Jev (`text`), the input values (`values`), and a judge not shown to Jev (`reached(page)`, code that inspects the screen or the saved data). It can also have steps that move to where the goal starts (`start(page)`). The reach rate, the steps, lostness and "done before reaching" all rest on the judge, so when the judge drifts from the goal's text, they all drift with it.

### Checking judges (`verify goals`)

For each goal, runs fixed steps one by one in a new context and looks at the judge's answer. Does not call Jev. Run it when adding or changing goals or judges, when changing the app's screens, and before running Jev.

| Steps | What they do | Answer the judge must give |
|---|---|---|
| Start | Nothing (the first screen) | not yet |
| Reach (`checks.reach`) | Fixed steps that correctly achieve the goal | "not yet" before, "reached" after (not too strict) |
| Near misses (`checks.misses`) | Steps that miss exactly one condition of the goal's text | not yet (not too loose) |

- Write near misses by splitting the goal's text into conditions and missing them one at a time. The reach steps meet every condition, so even a loose judge that overlooks a condition says "reached". Looseness shows only on steps that miss one condition.
- Besides missing conditions, add common ways to miss: not committing (stopping before save, cancelling a dialog), text that is only on screen mid-input, entering in the wrong place.
- A judge looks at the result after the goal is done, not at the shape of the steps on the way, so that it says "reached" when Jev achieves the goal by another correct path.
- Steps are written as Playwright actions. Unlike Jev, they may reach unnamed elements by CSS or the mouse.

There are four kinds of finding: says "reached" from the start (the judge looks at nothing), the reach steps do not reach (too strict, or wrong steps), a near miss says "reached" (too loose), and steps or judge do not work (not checked).

After a run, signs that a judge is wrong are Jev answering done while the judge says "not yet", and random steps reaching in few steps. Look at the image of the last screen and the record's `state` to decide whether the judge or Jev is right, and add the way to miss you found as a near miss.

### Milestones

With few runs that reach, the reach rate buries differences between versions or tool fixes in noise. Writing `milestones: [{ name, check(page) }]` in a goal checks the conditions the goal needs one by one, without showing them to Jev. `scenario`, `chaos` and `replay` check all of them on the first screen and after each step, record for each milestone the step that first met it and the point where the most were met at once, and show a table at the end.

- Screen milestones (like "only bed 1 is selected" in a dialog) and saved-data milestones (like "a weeding record was saved") can be mixed. A screen milestone stops being met when the dialog closes, so read "ever met" and "met at once" separately.
- Records from before a milestone was added can be counted too, by following the same steps with `replay` (without calling Jev).
- `verify goals` reports a milestone that is already met on the first screen, and shows a table of values after each set of steps.

## Deep along the path (`scenario`)

Sends Jev toward a goal. It goes deep along the path a person takes, so it hits bugs where random steps do not reach. Besides anomalies such as exceptions and 5xx (the "any step" rows of the table under "Mixing in detours" below), it catches failures the app reports as "could not do / could not save" (Jev's `failed`; at the end, the step before and the screen's text are listed for that run). A failure that the app catches and shows in a dialog does not appear to the exception, console or 5xx watchers, so this is the clue. At the same time, it counts whether it reached, the steps and how it got lost, to see how confusing the UI is.

- In an app that can reset its data (`resets: true`), before starting it presses each element on the first screen once, notes the ones that move elsewhere, and gives Jev the way to each place and the elements' names (look-around; `src/places.mjs`). This stands for a user who opens each tab and menu once. With `--no-look-around` it does not look around, and measures how hard places are to find for a user seeing the screen for the first time. Putting both side by side separates getting lost finding a place from getting lost inside it.
- By default the only driver is Jev. `--drivers jev,random` also runs random steps (`random`) for comparison (`--baseline-runs` is how many). Random steps almost never reach, and the comparison tells little, so they do not run by default.
- It shows a line per run, a breakdown of outcomes (reached, lost, failure reported by the app, trouble on Jev's side, fault of this tool), a table per goal (reached, steps, lostness, steps that did not change the screen, no matching element), close calls (steps where Jev's top two answers were close), the milestone table, and how many times Jev was called and the cost. Section 6 of [docs/getting-started.md](docs/getting-started.md) explains how to read them.
- Lostness (Smith 1996) is how much the same screens were revisited (0 is not lost, closer to 1 is more lost). Screens are counted by screen hash; R is, per goal, the number of distinct screens in the reaching run that visited the fewest.
- A run stopped by Jev (network and the like) is kept as `jev:kind`, and one stopped by a tool error (a wait running out and the like) as `tool-error`; neither counts toward the reach rate.

## Mixing in detours (`chaos`)

Makes 3 in 10 steps (`--detour-rate`) detours, and checks for anomalies while getting in the way of Jev heading to the goal. It does not predict results with a model of the app; it checks only rules that need no prediction. Data is compared through the copy the app hands over (`snapshot`).

| When | Check | When it differs |
|---|---|---|
| Any step (in any command) | Uncaught exceptions, 5xx responses | Anomaly (`exception`, `http`) |
| Any step | Console errors | Note (`console`) |
| Each time the screen is read (with `failureText`) | No new text reporting an app failure | Anomaly (`app-error`) |
| Steps that type into a field | The value right after typing is still there after the network settles | Anomaly (`input-changed`: a background response silently rewrote the typed value) |
| Detour "reload" (when no dialog is open) | Data does not change | Anomaly (`reload-data`) |
| Same | Screen does not change | Note (`reload-screen`; an open menu may disappear) |
| Detour "undo then redo", and the end of the run | Undo gives the data before the change, redo the data after | Anomaly (`undo-wrong`, `redo-wrong`) |
| Same | Undo does not change data | Note (`undo-none`) |
| Detour "open and cancel" (when a random press opened a dialog; Escape) | Data does not change | Anomaly (`cancel-data`) |
| Same | Back to the screen before the press | Note (`cancel-screen`) |
| Detour "random" (steps chosen as in `fuzz`) | (only the any-step checks) | — |
| Browser dialogs (alert, confirm), new tabs | The tool presses OK and passes the dialog's text on as a notice. A new tab of the same origin is reopened in the same tab | Note (`browser-dialog`, `new-tab`) |

- A detour is shown to Jev with "(interruption, not chosen by you)" in the field for its previous action. Detour steps do not count toward dead ends.
- Detours mid-run rarely pick undo, so at the end of the run the last change is undone and redone once, unless there is no change to check or a dialog is open (the record's `endCheck`; not counted in the steps).
- When a step brings the data back to a state already seen in the run (such as pressing the app's own undo or redo button), undo is not checked until the data changes again, because the next undo takes back the operation before that one. `fuzz` and `replay` do the same.
- A goal reached less often with detours than without means there are few clues for getting back to the goal after a detour.
- `--detour-rate 1` runs on detours only (does not call Jev; the key is still needed).

### Check sensitivity (`verify faults`)

Whether the checks really report anomalies is seen on an app with planted faults (the counterpart of near misses for judges). For each planted fault, fixed steps run with the fault planted and without it (the control). It passes when the fault is reported and the control reports no anomaly. Does not call Jev. Stops if it cannot find where to plant (when the app's code has changed).

field_plan does not patch the app's source; its parts rewrite the files they serve, only in the runs that plant a fault ([`tests/detour/faults.mjs`](https://github.com/yonhon/field_plan/blob/main/tests/detour/faults.mjs)).

| Fault | Planted as | Kind that should be reported |
|---|---|---|
| `exception` | Pressing the schedule tab throws an uncaught exception | `exception` |
| `reload-data` | Every open adds one crop | `reload-data` |
| `undo-wrong` | Every undo adds one crop | `undo-wrong` |
| `cancel-data` | Pressing Escape in the record dialog adds one crop | `cancel-data` |
| `save-failed` | Saving a work record fails (the app catches it and shows it in a dialog) | `app-error` |

Whether Jev with detours runs into a planted fault is seen with `chaos --fault NAME`. 5xx cannot be planted yet.

## Resuming a stopped run (`--resume`)

When a `scenario` or `chaos` run stops partway (Jev answered HTTP 402 because the TypeSafe credits ran out, for example), `--resume <record>` runs only what is left, with the options the record was run with. The finished runs are not run again, so their cost is not spent twice.

- Each run in a record keeps the options it was run with (`options`: drivers, goals, steps, runs, seed, detour rate, fault, latency) and whether it looked around. `--resume` builds the same order of runs from them, so no other options than `--jobs` can be given with it. Records written by 0.2.1 and earlier have no `options` and cannot be resumed.
- It runs again the runs stopped by trouble on Jev's side (`jev:kind`) and the runs not yet run. Other runs (including ones that did not reach, and tool errors) are kept from the record.
- Use the same command as the record (`chaos` for a `chaos` record). Random choices come from the seed, the run number and the goal, so resumed runs make the same random choices as an uninterrupted run would have. The look-around before starting is done again, for the goals that have runs left.
- It writes a new record with the kept runs and the new ones. The old record stays.
- The record is written after each run, so the finished runs are kept even if the process stops. When Jev answers HTTP 402, the message says so and shows the command to resume.

## Searching widely (`fuzz`)

Searches for anomalies with random steps, fast, for a set time and without a goal. Does not call Jev (no key and no goal judges needed; the goals' `values` are used as candidates to type).

```
npx detour fuzz --app <app.mjs> [--minutes 10] [--steps MAX] [--settled-minutes 2] [--settled-steps MAX]
  [--fast-segment 200] [--fast-wait 50] [--segment 40] [--seed 1] [--quiet 200] [--detour-rate 0.2] [--carry 1] [--shrink 20]
```

- **Steps**: press, type, Escape, Enter, and the browser's back and forward (only when there is somewhere to go). Of the values typed, half are the `values` of all goals, 3 in 10 are edge values (empty, 0, -1, dates that do not exist, full-width characters, HTML, long text and so on), and the rest are random text. Number fields mostly get numbers, date fields mostly dates. 2 in 10 typing steps append to the current value instead of clearing the field. If a field typed into by the previous step is still there, 3 in 10 steps type into it again.
- **Choosing elements**: half the steps choose evenly; the other half weigh elements picked less often in this search more heavily (to reach switches that appear only now and then).
- **Stages**: first only fast segments for `--minutes` minutes, then normal and checking segments in turn for `--settled-minutes` minutes (0 skips them). `--steps` and `--settled-steps` cap the steps of each stage.
  - Fast segments (`--fast-segment` steps): do not wait for the screen to settle; wait only until the DOM changes or `--fast-wait` milliseconds pass, then choose the next step. Watch only exceptions, 5xx and the like.
  - Normal segments (`--segment` steps): wait `--quiet` milliseconds for the screen to settle (`scenario` and `chaos` use 750). These become the paths for `replay --late`.
  - Checking segments (`--segment` steps): normal segments plus detour checks at the `--detour-rate`, and the data copy is checked too.
- **Segments**: each segment reopens the app and is recorded as one run (`runs/fuzz-*.json`; `driver` is `fuzz`). Records can be passed to `replay` and `replay --late`. If it leaves the app, it goes back.
- **Carrying data over** (`--carry 1`): if the app has `dump`, fast segments start with the data from the end of the previous segment even after reopening. After a segment with an anomaly the data goes back to the initial state, and that segment's starting data (`startData`) is kept in the record (shrinking and replaying open with that data).
- **Write marks**: counts, per step, the write requests that got a response (xhr and fetch that are not GET, HEAD or OPTIONS), and marks with `novelWrite` the writing steps not seen before. `replay --late` uses only segments with a mark, cut after the last marked step.
- **Shrinking**: when an anomaly appears, the steps up to it are rerun after reopening, and steps are removed while it still appears (up to `--shrink` times). The shrunk steps are also run at human speed; if the anomaly does not appear, they go to `replay --late`, and the anomaly is sorted into "also at human speed", "not at human speed, but when responses are late" or "only when fast". A shrunk run goes into the same record with `m` after its segment number (replay it with `--drivers fuzz --only 4m`). Of findings with the same signature (the kind, and the first line with numbers and IDs masked), only the first is shrunk.
- **Where exceptions happen**: an exception finding keeps the top 12 frames of the stack, shown as "called from:" in the report on shrunk anomalies.
- For a finding that appears only when fast, first suspect the tool's short waits (if the data copy is taken before the app saves a little later, the data looks changed).
- A different seed (`--seed`) takes different steps. Each seed finds different anomalies, so to find many, run a few times with different seeds.

## Replaying a record (`replay`)

Repeats the runs of a `scenario`, `chaos` or `fuzz` record with the same steps, without calling Jev or random steps. Use it to reproduce, at no cost, a run that got lost or found an anomaly, and to check with the same steps after fixing the app or the tool. When changing how the screen is presented to Jev, replay a baseline record before running Jev to see how the paths drift.

- Each step in a record has `act` (the action; the target's role, name and position; the value typed). Targets are found not by element number or tree position but by role, name, and position among elements of the same role whose names match when numbers are masked (so that one more row before it does not shift it).
- Screens and names are compared with numbers and IDs masked. If the first screen's shape differs from the record, that run is not replayed (`--force` replays it).
- Runs with detours repeat the detour checks with the same steps. Steps with no matching element, done before reaching, or trouble on Jev's side are skipped, since they did nothing on screen.
- For each run, it compares with the record: the steps replayed, the steps whose resulting screen matches the record, steps whose outcome differs, whether it reached, and the finding kinds. If the first screen, the number of steps, reaching and the finding kinds are the same, it "happened as recorded". Console errors from servers other than the app come and go for outside reasons, so they are not compared.
- Driver names (`driver`) are `jev`, `random`, `chaos` and `fuzz`. Old records write `chaos` as `detour` and `fuzz` as `explore`; they are read as today's names.

## Comparing records (`compare`)

Compares a new `scenario` or `chaos` record with a baseline, goal by goal. Use it after changing the app or the tool, instead of reading the two reports side by side. It reads only the two records (the baseline first): it opens neither the app nor a browser, and does not call Jev.

- Only goals and drivers that are in both records are compared; the others are listed by name. A new record often runs only the goals a change touched.
- For each goal and driver: runs that reached out of the counted runs, the mean steps of the reaching runs, and the runs not counted (trouble on Jev's side, tool errors). The milestone table shows, for each milestone, the runs that met it at least once.
- The first two lines show each record's version, goals, runs per goal and look-around, and the runs where the version changed during the run (`versionChanged`). Records with different `--runs`, or with and without look-around, still compare; read the difference from these lines.
- A goal is marked only when every run reached before and none reaches now. With about three runs, a difference of one run is noise, so other changes are shown as counts only.
- `--goals` and `--drivers` narrow what is compared. Old records are read with today's driver names, as in `replay`. A record that is not from `scenario` or `chaos` stops it with one line.

## Checking response timing (`replay --late`)

For example, take a screen that fills in the usual quantity, 100, when you choose an item:

1. You choose an item, and the app asks the server for its quantity.
2. Before the response arrives, you type 120 as the quantity.
3. The response arrives late and silently overwrites your 120 with 100.

When responses are fast this does not happen, so ordinary testing rarely finds it. `replay --late` holds the response and hands it over after the typing, so this order happens every time.

Checks for anomalies when the app's responses arrive later than a person's next action, at human speed or on a slow connection. A Jev run waits after each step for the responses and for the screen to settle, so responses arrive before the next step (unless they take longer than 8 seconds). Running Jev alone does not find this kind of anomaly.

- Borrows the steps of the reaching runs in a record as paths (`--all` also takes runs that did not reach). Does not call Jev. Runs with detours and the fast segments of `fuzz` are not used. Of runs with the same path, only the first is run (`--each` runs each).
- Holding responses: for xhr and fetch requests to the app's origin (and `apiOrigins`), the tool sends the request to the server, keeps the response, and hands it to the browser at a chosen time. The server receives requests in order; only when responses reach the browser is delayed. Loading the page and scripts is not held.
- For each run, it first runs twice without holding (the controls), notes per step the number of requests, how data changed and the shape of the resulting screen, and compares only what was the same in both (so the app's own variation is not taken for a timing effect).
- Exceptions, 5xx and the like that did not appear in the controls are also findings. Records are `runs/timing-*.json`.

| Form (`--forms`) | Steps tried | What the tool does | When it differs |
|---|---|---|---|
| `late-response` | Typing steps, and the nearest step with requests among the 3 before | Holds responses from the earlier step and hands them over after typing ends | Anomaly (`input-changed`). If a screen reader notice appears at the same time, note (`input-changed-notified`); if the field was rebuilt, note (`input-recreated`) |
| `reversed` | Typing steps with 2 or more requests | Holds responses and hands them over newest first | Anomaly (`stale-response`: an old response overwrote a newer result, for example) |
| `double-action` | Pressing steps that wrote data | Holds responses and presses again while waiting | Anomaly (`double-action`: data changed more than with one press, or what was written differs). If pressing twice after waiting gives the same, note as a step that writes on every press (`repeat-write`) |
| `navigate-away` | Pressing steps that wrote data | Holds responses and goes back to the previous screen while waiting | Anomaly (`write-mismatch`: data changed only partly, or what was written differs). If nothing was written, note (`write-lost`). If the screen gone back to changes from a response arriving later, note (`late-screen`) |
| `lagged` | Steps with requests that have a next step (all steps in one run) | Holds every step's responses and hands them over after the next step | Exceptions, 5xx and the like that did not appear in the controls |

- A field that is loading (`aria-busy`) or cannot be edited tells a person to wait, so the tool hands responses over before typing into it.
- What was written is compared only in fields that were the same in both controls (IDs and creation times drop out). When only the content differs, the same form and the controls are run once more each; if the difference does not repeat, it is a note (`data-unsteady`, since some apps write random values).
- If the element cannot be pressed again (disabled, hidden, gone), there is a guard against double presses.
- Apps that handle data inside the browser (Web Workers and the like) have few requests to hold, and may have no steps that fit any form.

## Survey (`verify fit`)

On a new app, before spending on Jev, sees whether this tool's runs work on the app. Goes around the screens with random steps, counts the following, and gives a verdict (○ and △). Records are `runs/survey-*.json`.

| What | Why | Guide |
|---|---|---|
| Kinds of screen | Whether random steps get around. One kind means the way the app is opened or waited on does not fit | 2 or more |
| Elements without a name | Jev chooses by name, so it cannot choose unnamed ones. People using screen readers cannot tell them apart either, so it is also a finding about the app. To find where to fix, `data-testid`, `title`, icons and nearby text are shown | none (if any, see whether the goals need them) |
| Failed actions | Whether the tool's way of telling unpressable elements (`hitTest` in `src/screen.mjs`) fits how the app overlaps things. Steps whose value does not fit the field come from typing goal values at random, so they are not counted as failures but reported separately | 5% or less |
| Elements that cannot be located | Whether the tool's way of finding elements (`locate`) fits the app's accessibility tree (a tool error) | 0 |
| Elements excluded as covered | Whether too many are excluded. Excluded elements are checked with a Playwright trial press (up to `--checks`) | 0 pressable |
| Unreadable iframes | Elements inside are invisible to Jev (a tool error) | 0 |

The guides are rough lines (`LIMITS` in `src/survey.mjs`). △ means something to look at before running Jev, not that Jev cannot run.

## What the tool cannot do

- It reads the screen's accessibility tree, so elements missing from the tree (contenteditable with no role, buttons that are `display: none` until hovered, inside a closed shadow DOM) are invisible to Jev. This is shown as-is, as the app being hard to read; the tool does not make up for it.
- There is no scrolling and no file choosing (it does not reach past lists that render only visible rows, or file fields).
- Only web apps that run in a browser.

Whether the tool can read and press each kind of screen structure can be checked on made-up pages (`patterns/pages.mjs`; does not call Jev).

```
node patterns/check.mjs              # all (about a minute)
node patterns/check.mjs date,range   # only the chosen pages
```

## Contents

- `detour.mjs`: the command. `src/cli.mjs` turns the first word and options into the runner's name and options.
- `src/index.mjs`: the entry point the parts read (seven names).
- `src/app.mjs`: the rules for the app's parts, and the shape check.
- `src/run-trial.mjs` and `src/resume.mjs` (`scenario`, `chaos`, and resuming them), `src/run-explore.mjs` and `src/explore.mjs` (`fuzz`), `src/run-replay.mjs` and `src/replay.mjs` (`replay`), `src/run-compare.mjs` (`compare`), `src/run-timing.mjs` and `src/timing.mjs` (`replay --late`), `src/run-survey.mjs` and `src/survey.mjs` (`verify fit`), `src/run-goal-check.mjs` and `src/judge-check.mjs` (`verify goals`), `src/run-fault-check.mjs` and `src/fault-check.mjs` (`verify faults`): the commands' runners, and the parts that count and summarise.
- `src/screen.mjs`: reads the screen as a table of elements (role, name, state, possible actions), the screen's text, and notices (status / alert / log). If a dialog is open, only inside it. Reads inside iframes, and options grouped under `<optgroup>`, too. Before steps are chosen, drops elements that cannot be pressed (under an overlay, invisible). Also makes the screen hash.
- `src/decide.mjs`, `src/jev.mjs`: ask Jev in two parts (first the action or a final answer done, failed or blocked; then its target, or `none`; past 254 targets, a group of them is chosen first). The prompts are in English.
- `src/requests.mjs`: counts the requests a step started, so that the tool can wait for them. `src/pool.mjs`: does runs at the same time (`--jobs`).
- `src/act.mjs`: performs steps (press, type one character at a time, select, Escape, Enter, back and forward).
- `src/places.mjs`: the look-around before starting.
- `src/milestones.mjs`: checks milestones.
- `src/invariants.mjs`, `src/detour.mjs`: the anomaly checks, and the parts that run detour checks in the browser.
- `src/report.mjs`: the summary of results (a line per run, outcome breakdown, tables, lostness, steps where it got lost, failures the app reported, milestone table), and the comparison of two records.
- `src/browser.mjs`: finds and starts playwright-core and Chrome.
- `src/i18n.mjs`, `src/messages/`: the output language, and the messages for each language.
- `src/random.mjs`, `src/args.mjs`: seeded random numbers, option parsing.
- `patterns/`: the screen structure checks (see "What the tool cannot do" above).

The design of `src/screen.mjs` and `src/decide.mjs` follows `@e2e-dev/decision` of e2e-inc/e2e (Apache-2.0). No code was copied. Unlike e2e, it does not absorb getting lost by re-checking done or stopping when nothing changes; getting lost is counted and kept.

## Documents

- [docs/getting-started.md](docs/getting-started.md): introduction and usage for new users ([日本語](docs/getting-started.ja.md)).
- [docs/decisions.md](docs/decisions.md): decisions and their reasons (license, third-party code, TypeSafe, languages, terms).
- [AGENTS.md](AGENTS.md): implementation rules for working on detour-test.
- Development records are in Japanese only: [docs/history.md](docs/history.md) (development history: what was done, fixes to the tool, results of the screen structure checks), [docs/roadmap.md](docs/roadmap.md) (the steps to release), and `docs/report-*.md` (trial records: what was taken from e2e, trials on field_plan).

## Tests

Tests of this tool itself, for working on detour-test. Run them from this repository's folder (separate from the tests of the app being tested).

```
npm test
```

The Node version is in `.node-version` (24). If you use a version manager (fnm and the like), run with that version. playwright-core is looked for in Node's global folder, so under another Node version it is not found and the browser tests are skipped. With fnm: `fnm exec npm test` (on Windows, `fnm exec npm.cmd test`).

Mutation testing ([mizchi/mutator](https://github.com/mizchi/mutator)) checks that the tests of the calculation files notice errors. It is installed only in `mutation/` (`npm --prefix mutation ci`), and run with `node mutation/run.mjs` (all files in `include` of `mutation/mutator.config.json`), `node mutation/run.mjs src/report.mjs` (one file) or `node mutation/run.mjs --since HEAD` (only uncommitted changes). mutator runs the tests with Vitest, so the tests it uses import `test` from `test/test-api.mjs` instead of `node:test`. Results are recorded in `docs/mutation-runs.md`.

The tests check Japanese messages, so `npm test` sets the output to Japanese with `test/setup-ja.mjs` first (whatever the OS or `DETOUR_LANG`). To run one file, also use `node --import ./test/setup-ja.mjs --test test/screen.test.mjs`. The English messages are checked by `test/i18n.test.mjs` (both catalogs have the same names, the English one has no Japanese, and reports in English contain no Japanese).

`test/hit.test.mjs`, `test/act.test.mjs` and others open made-up screens in Chrome. They are skipped if playwright-core or Chrome is not found. `test/timing-*.test.mjs` (the response timing check) and `test/explore-*.test.mjs` (the wide search) run the whole check on made-up apps served locally, so each test takes 30 seconds to a minute and a half. Each is in a file of its own so that they run at the same time. `test/patterns.test.mjs` checks that the screen structure pages that should pass do, and that those decided not to fix stop where decided.

While working, run only the tests for the files being changed. Before committing, run them all, browser tests included. GitHub Actions runs the same suite on Linux on every push to main and every pull request (`.github/workflows/test.yml`), and fails unless the summary shows `skipped 0`. Nothing runs them on Windows, so splitting the browser tests off means they do not get run there.

## License

MIT ([LICENSE](LICENSE)). For third-party code, see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
