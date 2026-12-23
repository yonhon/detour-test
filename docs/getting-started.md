# Getting started with detour-test

[日本語](getting-started.ja.md)

This guide is for people using detour-test for the first time. The first half walks through a run of field_plan (an app for farm field plans and work records; a public repository) on made-up data. The second half explains how to write what is needed to test your own app.

The workings are explained in detail in the [README](../README.md).

field_plan's screens are in Japanese, so its goals, the text on its screens and some lines of the examples below are in Japanese. The tool works the same way on an app in any language.

## 1. What the tool does

It finds bugs in web apps by using them the way a person does. It lets an AI (TypeSafe's Jev) operate the app while seeing only the browser screen, and sends it toward a set goal ("enter a weeding record for bed 1", for example). Standing in for a person seeing the screens for the first time, it catches failures deep along the path, and also counts how it gets lost on the way.

The tool's findings are either anomalies or notes. An anomaly is a strong suspicion of a bug; a person checks it and decides that it is a bug.

- **Going deep along the path** (`scenario`): it goes deep along the path a person takes, so where random steps do not reach, it hits failures the app reports as "could not do / could not save", and anomalies such as exceptions. At the same time, it counts whether it reached the goal, how many steps it took, how much it revisited the same screens (lostness), steps with no change on screen, and how many times it answered that no element matches, to see how confusing the UI is. Runs that first look around the screens (the default) and runs that do not are put side by side, to separate getting lost finding a place from getting lost inside it.
- **Mixing in detours** (`chaos`): mixes in detours (reload, undo then redo, open a dialog and close it with Escape, random steps) and catches exceptions, console errors, server 5xx, data mismatches and typed values being rewritten. These checks need no knowledge of how the app is built.
- **Searching widely for anomalies** (`fuzz`): clicks random steps fast, without a goal, looking for exceptions, 5xx and the like. It does not call Jev, so it needs neither an API key nor goal judges. Each anomaly found is shrunk to the steps it needs, and sorted by whether it also happens at human speed. Jev's runs, which follow steps toward a goal, are the base; `fuzz` is a net for anomalies that come from orders and values people rarely use.
- **Checking late responses** (`replay --late`): while following a recorded path, the tool decides when and in what order the app's responses reach the browser, so races of fast users or slow connections (a typed value overwritten by a response, a double save, and so on) happen every time. It does not call Jev.

What it cannot do:

- It cannot choose what is sent. `scenario` and `chaos` send the screen's content to Jev as it is, and the tool does not tell whether it is real data ("8. Decide before running" below).
- It reads the screen's accessibility tree, so elements missing from it (icon buttons without a name, for example) are unknown to Jev. The survey (`verify fit`) counts them first.
- Only web apps that run in a browser.

## 2. What you need

| What | Versions tested | Notes |
|---|---|---|
| OS | Windows 11; Ubuntu and macOS | Windows by hand; Ubuntu and macOS run the tool's own tests on GitHub Actions on every push (`ubuntu-26.04`, `macos-26`) |
| Node.js | 24.16.0 | 24 or later (`engines` in `package.json`) |
| playwright-core (npm package) | 1.65.0, 1.66.0 | The version that does not download browsers. Install it where detour-test is, or `npm install -g playwright-core` |
| Google Chrome | 159 | The installed one is used |
| Git | | To get the app to test, and for the app version kept in records |
| TypeSafe API key | | Only for calling Jev (`scenario`, `chaos`) |

- `playwright install` (downloading browsers) is not needed. The installed Chrome is used.
- playwright-core is looked for first where detour-test can import it, then in Node's global folder. If it is installed elsewhere, put its folder in the environment variable `DETOUR_PLAYWRIGHT`.
- Chrome is found automatically in the OS's usual places. If it is not found, put the path of its executable in the environment variable `DETOUR_CHROME`.
- Output is in Japanese if the OS language is Japanese, and in English otherwise. `--lang en` (or the environment variable `DETOUR_LANG=en`) makes it English, `--lang ja` Japanese. The output examples in this guide are in English.
- The command examples are written for bash (Git Bash on Windows). In PowerShell, read a one-off environment variable like `TYPESAFE_API_KEY=... npx ...` as `$env:TYPESAFE_API_KEY = "..."`.

## 3. A walk-through on field_plan

field_plan's `tests/detour/` has everything detour-test needs: how to open the app (`app.mjs`), goals and judges (`goals.mjs`), made-up starting data (`seed.mjs`) and faults to plant on purpose (`faults.mjs`). These parts serve the repository's `app/` with their own small server and open it with the browser's storage (localStorage), so there is no database or server to start. Made-up data is loaded again on every open, so nothing is left over from the previous run.

### 3.1 Get field_plan and install

```bash
git clone https://github.com/yonhon/field_plan.git
cd field_plan
npm install --prefix tests/detour
```

- field_plan has no `package.json` at its top, so detour-test goes in `tests/detour/` with the parts. Every command below is typed in the field_plan folder, in the form `npx --prefix tests/detour detour …`.
- npm also installs playwright-core there, because detour-test names it as a peer dependency (npm 7 or later).

### 3.2 Run the survey (no Jev)

```bash
npx --prefix tests/detour detour verify fit --app tests/detour/app.mjs --runs 2 --lang en
```

It clicks around the screens at random and sees whether this tool's runs work on the app. `--runs 2` is 2 runs of 15 steps, about a minute (the default is 5 runs). At the end comes an assessment like this:

```
Survey: field_plan (de22985 2026-12-16), 30 steps (30 with an action). Jev was not called
Screens: 15 kinds (/index.html 15). On average 20.6 clickable or editable elements per step
On average 0.0 covered and 0.0 invisible elements per step (both excluded from the choices)

Actions whose value did not fit the field: 2 (not counted as failures)
  submit [e9] combobox "全体か区画か畝" <- "収穫"
  type [e6] combobox "見込みを記録する作付" <- "2026-11-20"

Assessment:
  ○ Visited 15 kinds of screen
  ○ No element without a name
  ○ 0 / 30 actions failed (0.0%), within the limit (5.0%)
  ○ No element that could not be located
  ○ No element was excluded as covered
  ○ No iframe whose content could not be read
```

A △ means "look at this before running Jev", not that Jev cannot run. How to read it is under "Survey assessment" in "6. Reading the results". "Actions whose value did not fit the field" come from the survey typing goal values at random, and do not affect the assessment.

### 3.3 Check the goal judges (no Jev)

Goals are written in the parts' `goals`. A goal is the text given to Jev, a "reached" judge not shown to Jev, and steps that check the judge. field_plan's goal g1 ([`tests/detour/goals.mjs`](https://github.com/yonhon/field_plan/blob/main/tests/detour/goals.mjs)) is:

```js
g1: {
  text: "畝1 の試験菜で、2026年11月9日に除草をした。その作業の記録（実績）を入れてください。",
  values: ["2026-11-09"],
  reached: async (page) => (await records(page)).some((r) => r.type === "weed" && r.date === "2026-11-09" && sameOn(r.on, [0])),
  milestones: [logOpen, typeChosen("weed", "除草"), onlyBed(0), dateIs("2026-11-09"), saved("weed", "除草")],
  checks: {
    reach: (page) => addRecord(page, { kind: "weed", date: "2026-11-09", on: [0] }),
    misses: {
      "日が違う": (page) => addRecord(page, { kind: "weed", date: "2026-11-10", on: [0] }),
      "畝が違う": (page) => addRecord(page, { kind: "weed", date: "2026-11-09", on: [1] }),
      "両方の畝": (page) => addRecord(page, { kind: "weed", date: "2026-11-09", on: [0, 1] }),
      "保存しない": (page) => addRecord(page, { kind: "weed", date: "2026-11-09", on: [0], commit: false }),
    },
  },
},
```

- `text`: the goal's text given to Jev. It is in the screen's language (Japanese for field_plan) and says what counts as done, not the steps to get there. Here: "I weeded the test greens on bed 1 on 9 November 2026. Enter the record of that work (as done)."
- `values`: candidate values for input fields. Jev types only the values listed here.
- `reached`: the judge of whether the goal was reached, not shown to Jev. g1 reads the saved work records (`records` is a function in the parts) and checks all three conditions of the goal's text (weeding, 9 November, bed 1 only).
- `milestones`: milestones on the way. Even in runs that do not reach, they show how far it got.
- `checks`: steps that check the judge. `reach` achieves the goal; `misses` are near misses that each miss exactly one condition (wrong date, wrong bed, both beds, not saved). `addRecord` is Playwright steps, written in the parts, that operate the record dialog.

Section 4.4 explains how to write goals. This command runs those steps and checks the judges:

```bash
npx --prefix tests/detour detour verify goals --app tests/detour/app.mjs --lang en
```

For each goal, it checks the "reached" judge with fixed steps. The judge is right if it says "not reached" on the first screen, "reached" after the steps that achieve the goal, and "not reached" after the near misses (wrong date, not saved, wrong bed and so on). For field_plan's 14 goals it takes about two and a half minutes. Each goal gets a table of whether each milestone was met (○) after each set of steps, and when this line comes last, Jev can be run:

```
No findings: every judge was false on the start screen and after near-miss steps, and true after the reaching steps.
```

When a judge is off, the reach rate, the steps and everything else are off with it. Run this when adding goals, fixing judges, or changing the app's screens.

### 3.4 Run Jev

```bash
TYPESAFE_API_KEY="<key>" npx --prefix tests/detour detour scenario --app tests/detour/app.mjs --goals g1,g4 --runs 1 --lang en
```

- field_plan's parts load the data again on every open (`resets: true`), so before starting, it presses each element on the first screen once to see which screen has which elements. Add `--no-look-around` to skip this.
- Cost guide: running field_plan's 14 goals 3 times each (42 runs) cost $0.13–$0.15 and took 14–19 minutes. At the end, the number of calls and an estimate from the input tokens are shown as `Jev: <calls> calls, <tokens> input tokens, $<amount>`.
- Pass the key once, on the command line. Do not write it into a file or a repository.

There is one line per run, and at the end a breakdown of outcomes, a table per goal, failures the app reported, and the milestone table. Below is part of a run of the 14 goals, 3 times each (the screen text and milestone names come from field_plan, so they are in Japanese):

```
Jev g1 run1: reached, 7 steps, 20–59 choices per step, steps with no change on screen 0, failed actions 0, no matching element 0, done before reaching 0, steps with an answer below 0.4 0, close calls (top two within 0.1) 0, anomalies 0, notes 6
Jev g3 run1: failed, 10 steps, 5–71 choices per step, steps with no change on screen 3, failed actions 1, no matching element 0, done before reaching 0, steps with an answer below 0.4 2, close calls (top two within 0.1) 1, anomalies 1, notes 6

| Goal | Driver | Reached | Steps when reached | Lostness (reached runs) | Steps with no change (per run) | No matching element (per run) | Runs not counted |
|---|---|---|---|---|---|---|---|
| g1 | Jev | 3/3 | 7.0 | 0.00 (0.00–0.00) | 0.0 | 0.0 |  |
| g3 | Jev | 0/3 | — | — | 2.3 | 0.0 |  |
| g6 | Jev | 0/3 | — | — | 7.0 | 7.0 |  |

Failures shown by the app (runs where Jev answered failed; check them before filing an issue): 5
- g3#1 step 10: previous action tap [e17] button "保存する". Screen: 保存できませんでした。画面を、保存されている内容に戻します。 Cannot read properties of null (reading 'split')

| Goal | Driver | Milestones | Met together |
|---|---|---|---|
| g1 | Jev | 実績の記録の窓を開いた 3/3、除草を選んだ 3/3、畝1 だけを選んだ 3/3、日付を 2026-11-09 にした 3/3、除草の記録を保存した 3/3 | 4.0 / 5 |
```

In g3, Jev went deep along the path and hit a bug in the app (with work that has only an end date, the screen after saving breaks; the screen says "could not save; the screen goes back to what is saved"). In g6, it answered 7 times that no element matches, and got stuck.

The record (the number of choices per step, the step chosen, Jev's top probabilities) and a screenshot of the last screen are kept in `tests/detour/runs/`. `runs/` is not committed to git.

`chaos` mixes detours (reload, undo then redo, open a dialog and cancel, random steps) into 3 in 10 of Jev's steps toward the goal (the share is `--detour-rate`). This produces orders the straight path of `scenario` never takes, and it also checks for data mismatches after detours (data changing on reload, undo not matching, and so on). It uses the same goals and record format as `scenario`, and costs about the same (4.6).

### 3.5 Replay a record (no Jev)

```bash
npx --prefix tests/detour detour replay --app tests/detour/app.mjs tests/detour/runs/<record>.json --goals g1 --only 1 --lang en
```

Repeats a recorded run with the same steps, without calling Jev. A run that got lost or found an anomaly can be reproduced any number of times at no cost. It is also used to check with the same steps after fixing the app. If the first screen, the number of steps, reaching and the finding kinds are the same as the record, it says the run happened as recorded.

Replaying a Jev run (goal g1, run 1) gave this (about 15 seconds):

```
Replay jev g1 run1: the app version differs from the record (c8008b1 2026-12-12; now de22985 2026-12-16). If results differ, suspect the version too
Replay jev g1 run1: 7 / 7 steps, screen after the action same as the record 7, different action outcome 0, reached (recorded reached), same finding kinds as the record (console)

Runs that happened as recorded (same first screen, steps, result and finding kinds): 1 / 1
```

Even when the app version differs from the one recorded, the targets of steps are found by role and name, so a replay works as long as the screens have not changed much. When changing how the screens are presented, replay a baseline record before running Jev, to see at which step the path drifts.

After running Jev again, compare the new record with the baseline (no Jev, no browser):

```bash
npx --prefix tests/detour detour compare tests/detour/runs/<baseline>.json tests/detour/runs/<new>.json --lang en
```

Comparing the baseline of 2026-12-18 with a record of 2026-12-20, taken after fixing the screens on the way to g6–g10 (narrowed with `--goals g6,g8`), gave this at once:

```
Baseline: jev-2026-12-18T12-07-04-501Z.json (version e2e005c 2026-12-18, 2 goals, 3 runs per goal, look-around)
New: jev-2026-12-20T10-05-20-633Z.json (version bb52a8e 2026-12-20, 2 goals, 3 runs per goal, look-around)

| Goal | Driver | Reached (baseline → new) | Mean steps of reached runs (baseline → new) | Not counted (baseline → new) |
|---|---|---|---|---|
| g6 | Jev | 0/3 → 3/3 | — → 5.0 |  |
| g8 | Jev | 0/3 → 3/3 | — → 6.0 |  |

Milestones (runs that met each at least once / counted runs with milestones; baseline → new)

| Goal | Driver | Milestone | Met (baseline → new) |
|---|---|---|---|
| g6 | Jev | 工程の計画の窓を開いた | 0/3 → 3/3 |
| g6 | Jev | 畝2 を選んだ | 0/3 → 3/3 |
| g6 | Jev | 作付を削除して保存した | 0/3 → 3/3 |
| g8 | Jev | 工程の計画の窓を開いた | 0/3 → 3/3 |
| g8 | Jev | 畝2 を選んだ | 0/3 → 3/3 |
| g8 | Jev | 品目に別の菜を選んだ | 0/3 → 3/3 |
| g8 | Jev | 品目を替えて保存した | 0/3 → 3/3 |

Goals reached in every run before and in none now: 0. With about three runs, read a difference of one run as noise
```

Only goals in both records are compared (the others are listed by name). A goal is marked only when it reached in every run before and in none now; with three runs, read a difference of one run as noise. The milestones show how far the runs got, even when the reach counts are the same.

### 3.6 Search widely for anomalies (no Jev)

```bash
npx --prefix tests/detour detour fuzz --app tests/detour/app.mjs --seed 1 --lang en
```

Searches for anomalies by clicking random steps fast, without a goal. First a fast stage that does not wait for the screen to settle, for 10 minutes, then a normal stage that does wait, for 2 minutes (when an anomaly appears, time to shrink it is added). For a short try, shorten it like `--minutes 1 --settled-minutes 0.5`.

With `--minutes 1 --settled-minutes 0.5 --seed 1 --shrink 5` it printed this in about two and a half minutes (including the shrinking; some lines left out). The time depends on what is shrunk: on a later version of field_plan, the same command took six minutes, most of it shrinking an anomaly of the same kind:

```
12 segments, 1163 steps, 90 s. Fast segments 1099 steps (20.2 per second), other segments 64 steps (2.3 per second). 503 screen shapes after actions
Segments with new writes (used by replay --late): 0
Anomalies: app-error 3
Notes: console 126, browser-dialog 5, new-tab 1
  console 51x: Failed to load resource: net::ERR_FAILED (https://www.jma.go.jp/bosai/amedas/const/amedastable.json)
…
Shrunk anomalies:
- app-error: text: 元に戻せませんでした: segment 8 (fast) step 180. Rerunning the same 180 steps did not bring it back (that run only; not shrunk)
- app-error: paragraph: 元に戻せませんでした ほかの画面や端末で、あとから変わっているので、戻せません: segment 9 (fast) step 41 → shrunk to 41 steps (8 runs). only when fast (replay --late did not run: in the control run, the target of step 19 was not found (button "直す" number 3)). Recorded as run 9m
    1. tap [e15] button "全体を表示"
    …
```

- `app-error` means a notice matching the parts' `failureText` appeared on screen. Here it hit an open bug in field_plan: clicking fast makes undo get refused (元に戻せませんでした, "could not undo"; it was changed later on another screen or device). Run at human speed, the 41 shrunk steps did not bring it back, so it is "only when fast". But the reason is that replay --late did not run, so whether it happens when responses are late was not checked ("Wide search results" in "6. Reading the results").
- The `console` lines come from the parts blocking outside traffic (weather, fonts), and are not anomalies.
- The exit code is 1 when there are anomalies.

After an anomaly come the steps shrunk to what it needs, and whether it also happens at human speed (how to read them is under "Wide search results" in "6. Reading the results"). On field_plan, it hits the bug that is still open once in a few runs.

- A different seed (`--seed`) takes different steps. Each seed finds different anomalies, and some find none. To find many, run a few times with different seeds (only the time grows).
- field_plan runs a `fuzz` of about 20 seconds in its regular end-to-end tests, with a new seed each time ([`tests/e2e/fuzz.test.mjs`](https://github.com/yonhon/field_plan/blob/main/tests/e2e/fuzz.test.mjs)). The exit code is 1 when there are anomalies, so it fits in a test.

### 3.7 Check response timing (no Jev)

```bash
npx --prefix tests/detour detour replay --app tests/detour/app.mjs tests/detour/runs/<record>.json --late --lang en
```

Borrows the steps of the reaching runs in a record as paths, and holds back or reorders the app's responses to look for anomalies (how to read it is under "Response timing check" in "6. Reading the results"). It works on apps that talk to a server. The way field_plan's parts usually open the app (browser storage) makes no requests to a server, so it runs the paths but finds no request to hold, and reports no anomalies (about 80 seconds for the two runs of 3.4). With field_plan's Supabase running locally, the environment variable `DETOUR_FIELD_PLAN_DB=local-supabase` opens the app connected to it, and requests to Supabase's API can be held (field_plan's `docs/development.md`).

### 3.8 Check the sensitivity of the anomaly checks (no Jev)

```bash
npx --prefix tests/detour detour verify faults --app tests/detour/app.mjs --lang en
```

field_plan's parts can plant 5 faults (an exception, data differing after reload, undo going wrong, data changing on cancel, a notice of a failed save). For each, fixed steps run with the fault planted and without it, to see whether the tool's checks report the anomaly. It takes about 30 seconds. At the end comes a table of the findings for each fault, planted and not planted (the control).

## 4. Testing your own app

### 4.1 Check before starting

- **Which app, account and data to run on**: every command really operates the app, and random steps and detours also press delete buttons, so data changes. `scenario` and `chaos` send the screen's content to Jev. Do not run it on a production environment or on data in actual use (chapter 8). field_plan's parts open the app with made-up data loaded again.
- **Whether each run can start from the same state**: if a previous run's actions remain, runs cannot be compared or replayed. Decide how: reload seed data, use a new test account per run, restore the database, and so on. field_plan's parts load made-up data into the browser's storage on every open.
- **Whether a reset fetches from outside every time**: in an app that fetches photos and the like from outside servers each time it builds demo data, rebuilding the app for every run puts load on those servers every time. Choose a way to reset that does not rebuild.
- **Whether you can start it locally or similar**: it is opened many times, so run it locally or in a test environment.
- **Whether outside traffic can be blocked**: field_plan's parts block all traffic to outside the screen: the production database, weather, fonts. This keeps the runs away from production and keeps results from swaying with outside conditions.

### 4.2 Write the app's parts

Install detour-test in the repository of the app to test (`npm install --save-dev detour-test playwright-core`), create `app.mjs` in the folder for the parts (`tests/detour/` or similar), and export the parts as one object with `export default`. The smallest form is this (a task list app as the example):

```js
// tests/detour/app.mjs
import { watchPage } from "detour-test";

const URL = "http://localhost:8080";

// Wait until the screen is complete. With soft, do not throw if the wait runs out (used after a reload)
async function ready(page, { timeout = 30000, soft = false } = {}) {
  try {
    await page.getByRole("heading", { name: "Tasks" }).waitFor({ timeout });
  } catch (error) {
    if (!soft) throw error;
  }
}

// Open the goal's first screen in a new context. Create the watcher right after the page (it also catches errors while opening)
async function fresh(browser) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "en-US" });
  const page = await context.newPage();
  const watcher = watchPage(page);
  await page.goto(URL, { waitUntil: "load" });
  await ready(page);
  return { context, page, watcher };
}

const hasTask = async (page, name) => (await page.getByRole("listitem").filter({ hasText: name }).count()) > 0;

export default {
  name: "todo",
  description: "A task list app in the browser. You only know what the screen shows.",
  fresh,
  ready,
  goals: {
    g1: {
      text: 'Add a task named "Buy seeds".',
      values: ["Buy seeds"],
      reached: (page) => hasTask(page, "Buy seeds"),
      checks: {
        reach: async (page) => {
          await page.getByRole("textbox", { name: "New task" }).fill("Buy seeds");
          await page.keyboard.press("Enter");
        },
        misses: {
          "not committed": (page) => page.getByRole("textbox", { name: "New task" }).fill("Buy seeds"),
          "wrong name": async (page) => {
            await page.getByRole("textbox", { name: "New task" }).fill("Buy seed");
            await page.keyboard.press("Enter");
          },
        },
      },
    },
  },
};
```

At first, one provisional goal in `goals` is enough. Write the goals after the survey (4.3) has shown the screens and elements (4.4). Even for a provisional goal, put values that may be typed into input fields in `values` (the survey and `fuzz` go around typing the `values` of all goals). `checks` can be added later. The example above is the form after the goals are written (4.4).

The list of parts is in "The app's parts" in the [README](../README.md). If the shape is wrong, the command lists the missing parts and stops. field_plan's [`tests/detour/app.mjs`](https://github.com/yonhon/field_plan/blob/main/tests/detour/app.mjs) is an example with every part, down to the data copy (`snapshot`), the undo keys (`undo`), carrying data over (`dump`), the failure notice text (`failureText`) and planting faults (`faults`).

Notes on writing the parts:

- `ready` waits for an element that appears when the screen is complete, not for a fixed number of seconds.
- `snapshot` reads from the API, the database or browser storage. With it, the detours also check that data does not change. Leave out append-only history tables (change logs and the like): their rows stay after an undo.
- Match `failureText` to the start of the text the app uses to report a failure. Matching the middle of the text also catches screens that merely quote failure text, such as an update list (field_plan once caught "保存に失敗しました" ("failed to save") quoted in its change history). Leave out text that appears every time because the run blocks outside traffic ("could not load the weather" and the like).
- If login is needed, do it in `fresh`. Keep passwords out of the repository; read them from a file outside it or from an environment variable.

### 4.3 Run the survey (no Jev)

```bash
npx detour verify fit --app tests/detour/app.mjs
```

Once the parts are written, run the survey before writing goals. Writing goals and checking judges takes work, and running Jev costs money. Before that, see without calling Jev whether this tool's runs work on the app. The survey is meant to show four things:

- **Whether the parts fit**: if it gets around only one kind of screen, `fresh` or `ready` does not fit. Fix that before the goals.
- **Whether the tool fits the app**: failed actions, elements that cannot be located, and too many elements excluded as covered are signs that the tool's way of telling elements apart does not fit how the app is built. Running Jev without fixing that skews the lost counts by the tool rather than the app. Structures the tool has been fixed for are listed in "これまでの手当て" in [docs/history.md](history.md) (in Japanese).
- **Which goals Jev can test**: Jev chooses elements by name, so a goal that goes through unnamed elements cannot be measured as it is. Before writing goals, you can decide whether to add names to the app, avoid the goal, or read that goal's results as including confusion from the missing names (not comparing it with the other goals on the same scale).
- **Material for goals**: you see which screens there are and what the elements are called. Write the goals' text and judges in the words of these screens.

How to read the assessment is under "Survey assessment" in "6. Reading the results". After fixing the app or the tool, run it again to see whether the △ are gone.

After the survey, you can search widely for anomalies even before writing goals (`fuzz`, 3.6). It needs neither Jev nor goal judges (the provisional goal's `values` are used as values to type). If the survey says the tool does not fit (many failed actions, for example), fix that first. Otherwise the steps miss, and fewer screens are reached.

If many elements have no name and the app cannot be fixed right away, you can make a **named version** to compare. Leave the app as it is, and in `fresh` pass `context.addInitScript` a script that, on every page open, adds text the app already has (input field labels, button tooltips) as `aria-label`. Mark the record's version (`version()`) so the named version can be told apart.


```js
// Give buttons and links without text the name of their tooltip (title), which the app already has
function addNames() {
  const run = () => {
    for (const el of document.querySelectorAll("button:not([aria-label]), a:not([aria-label])")) {
      if (!el.textContent.trim() && el.title) el.setAttribute("aria-label", el.title);
    }
  };
  document.addEventListener("DOMContentLoaded", () => {
    run();
    new MutationObserver(run).observe(document.body, { subtree: true, childList: true });
  });
}

// In fresh, before page.goto:
await context.addInitScript(addNames);
```

- Add only text the app already has somewhere on screen. If the tool makes names up, the app's confusingness can no longer be measured.
- Run Jev on the app as it is first, then run the same goals on the named version and compare (4.5). If reaching changes, the confusion in that goal comes from the missing names. If not, something else is confusing.

### 4.4 Write the goals

Replace the provisional goal with real ones. Each goal is made of:

- `text`: the goal's text given to Jev. Write it in the screen's language (Japanese for field_plan), so that it is clear what counts as done. Do not write the steps (with steps written out, getting lost cannot be measured).
- `values`: candidate values for input fields. Jev and random steps type only these values into input fields. A `<select>` is also chosen by typing a value, so include the labels of the options it should choose.
- `reached(page)`: the judge of whether the goal was reached, not shown to Jev. It inspects the screen or the data and returns true / false.
- `start(page)` (optional): steps from the first screen to where the goal starts. Use it to look only at how confusing that place is, without measuring how to get there (field_plan's g1s–g4s are versions of g1–g4 that start on the screen where the goal's work is).
- `checks`: steps that check the judge. `reach` achieves the goal; `misses` are near misses (wrong name, not committed, done in another place, and so on). `verify goals` runs them. Unlike Jev, the steps may reach unnamed elements.
- `milestones` (optional): milestones on the way (`[{ name, check(page) }]`). Even runs that do not reach can be compared by how far they got ("Milestones" in the [README](../README.md)).

Notes on writing them:

- A judge checks every condition in the goal's text. A judge that looks only at the name and not at the other conditions (amount, kind, date, target bed and so on) is too loose.
- Make the judge tolerate differences in the shape of the screen after reaching. If it is too strict, it says "not yet" even when the goal was reached.
- Starting with 3–5 goals of different difficulty makes the results easier to read. field_plan's goals mix difficulties: records done in one dialog (g1–g3), operations on the screen's diagram (g4), plan operations (g5–g8), and goals that span plans and records (g9–g10) ([`tests/detour/goals.mjs`](https://github.com/yonhon/field_plan/blob/main/tests/detour/goals.mjs)).

### 4.5 The order of runs after writing goals

1. `verify goals`: check the judges. Fix judges or steps until it says "No findings".
2. `scenario --runs 1`: first run each goal once and look at the records and screenshots. For goals that stopped, look at the step chosen at each step in the record and the table of elements given to Jev (`state.screen.elements`), to see where something was not visible.
3. If you made a named version (4.3), run it once per goal too, and compare with 2.
4. Run more times (`--runs 3` or similar). Run the same number without look-around (`--no-look-around`) and with `chaos`, and keep them as baseline records.
5. Reproduce runs of interest with `replay`.
6. `replay <record.json> --late`: check response timing on the paths of the reaching runs (Jev is not called). It works when the app talks to a server. Runs with the same path are run only once, so even with a record of many runs, the time depends on the number of paths (about a minute per path).

The whole order up to here is: parts and a provisional goal (4.2) → survey (4.3) → goals (4.4) → judge check → Jev → response timing check. Jev is called only in the Jev step. `fuzz` (3.6), which searches widely for anomalies, can run before or after any step once the survey is done.

### 4.6 When to run what

Each command differs in time, cost and what it gives. Below are values measured on field_plan (14 goals, made-up data, browser storage) and the recommended runs. On your own app, time and cost change with the number of goals, the steps per run and the size of the screens, so estimate with "How to estimate" below and adjust.

The times are reference values for comparing commands with each other. They were measured on an Intel Core Ultra 5 225H (14 threads) with 32 GB of memory, on Windows 11. They change with the app's weight, the PC and how fast Jev answers.

| Command and options | Time | Jev cost | What it gives |
|---|---|---|---|
| `verify fit --runs 2` | 1 min | none | Whether the tool fits the app |
| `verify goals` | 2.5 min | none | Mistakes in judges and steps |
| `verify faults` | 30 s | none | Whether the anomaly checks work on the app |
| `scenario --runs 3` (with look-around) | 19 min | $0.15 | Where it stops, a record of every step, failures the app reported |
| `scenario --runs 3 --no-look-around` | 14 min | $0.13 | How hard places are to find |
| `chaos --runs 3` | 24 min | $0.14 | Anomalies after detours |
| `fuzz` (default: 10 min fast stage and 2 min normal stage) | about 12 min (+ shrinking) | none | Anomalies from orders and values people do not use |
| `fuzz --minutes 0.1 --settled-minutes 0.2` | about 20 s | none | A short net for end-to-end tests |
| `replay` (1 run) | about 10 s | none | Reproducing anomalies found, and checking after a fix |
| `compare` | under 1 s | none | A new record against the baseline, by goal and milestone |

Recommended runs:

| When | What to run | Why |
|---|---|---|
| **Starting on a new app (once)** | `verify fit` → write goals → `verify goals` → `scenario --runs 1` → (if it stopped at unnamed elements) `--runs 1` on a named version → as baseline records, `scenario --runs 3` and 3 runs each with `--no-look-around` and `chaos` → `replay --late` on the records of the reaching runs | Fix where the tool does not fit and mistakes in judges first. The baseline records are for later comparison |
| **Regular tests** | A short `fuzz` (a new seed each time) | Hits anomalies a change brought in, at no cost. If it fails, rerun with the same seed; if it reproduces, it is a bug |
| **After changing the app's screens** | `replay` the baseline records to see where the paths drift → `verify goals` → `scenario` or `chaos` on the goals related to the change, narrowed with `--goals` → `compare` the new record with the baseline. After changing how data is saved or loaded, `replay --late` too | Replays cost nothing and show the step that drifted. Jev is used only where things changed |
| **Looking for anomalies (now and then)** | `fuzz` (a few times with different seeds) → `replay --late` on its record | Each seed finds different anomalies |
| **After upgrading the tool** | `verify fit --runs 2`, `verify goals`, a few `replay` runs of the baseline records | Check that changes in the tool do not skew the lost counts |

What field_plan runs for each kind of change is in "detour-test で流す" in field_plan's `docs/development.md` (in Japanese).

Runs with look-around (the default in apps with `resets: true`) and runs without it (`--no-look-around`) measure different things. With look-around, Jev starts knowing which screen has which elements, so getting lost inside a place and failures deep along the path show. Without it, how hard places are to find shows. On field_plan, 19 of 42 runs reached with look-around, and 7 without.

#### How to estimate (for your own app)

- **Time per step**: most of the time is waiting after each step until its requests have finished and the screen has not changed for 0.75 seconds. Jev takes less than a second to think. Time is roughly "runs × goals × steps × 1–2 seconds" on an app that responds at once (longer by the wait for responses on others), plus reopening and the look-around for each run. In an app where each run has data of its own, `--jobs 4` does four runs at the same time (README, "Usage").
- **Jev cost**: Jev answers 2 questions per step (the action and the target). The input tokens per question depend on the size of the screen. Cost is roughly "Jev's steps × 2 × cost per question". Use the `Jev: …` line at the end to see the cost per run on your app, and estimate from that.
- **Time for `replay --late`**: about a minute per path (it runs twice without holding responses and tries each form, so one path is run many times). The time depends on the number of paths, not the number of runs in the record.
- **What depends on the app**: in an app that does not talk to a server, `replay --late` has almost no steps to try. In an app without undo keys, the undo then redo check does not work. In an app without a data copy (`snapshot`), the data checks do not work.

Guides for changing the runs:

- If a goal's results vary between runs, narrow to that goal with `--goals` and run more times. A goal whose results agree needs only one run.
- To keep cost down, narrow the goals with `--goals`. `verify`, `replay`, `fuzz` and random steps do not call Jev.
- To find more anomalies, give `fuzz` more time and more seeds (only the time grows).

## 5. Commands

| Command | Jev | What it does | Main options |
|---|---|---|---|
| `verify fit` | no | Survey (whether the tool fits the app) | `--runs 5` `--steps 15` `--seed 1` `--checks 30` |
| `verify goals` | no | Checks the goal judges | `--goals g1,g2` `--jobs 1` |
| `verify faults` | no | Sensitivity of the anomaly checks (on an app with planted faults) | `--faults` |
| `scenario` | with `jev` | Goes straight toward the goal (Jev; with `--drivers jev,random`, random steps too for comparison). Counts how it gets lost, and catches failures the app reports (`failed`) | `--drivers jev,random` `--goals` `--runs 1` `--baseline-runs` `--steps 15` `--seed 1` `--latency` `--no-look-around` `--jobs 1` `--resume <record.json>` |
| `chaos` | yes | Mixes detours into Jev's way to the goal, and checks for anomalies | `--goals` `--runs 1` `--steps 15` `--seed 1` `--detour-rate 0.3` `--fault` `--latency` `--no-look-around` `--jobs 1` `--resume <record.json>` |
| `fuzz` | no | Clicks fast without a goal to search for anomalies (a fast stage, then a normal stage). Records each segment; anomalies are shrunk and sorted into also at human speed, when responses are late, or only when fast | `--minutes 10` `--steps` `--settled-minutes 2` `--settled-steps` `--fast-segment 200` `--fast-wait 50` `--segment 40` `--seed 1` `--quiet 200` `--detour-rate 0.2` `--carry 1` `--shrink 20` |
| `replay` | no | Replays a record | `<record.json>` `--goals` `--only` `--drivers` `--fault` `--force` `--latency` `--jobs 1` |
| `compare` | no | Compares a new record with a baseline, by goal and milestone | `<baseline.json> <new.json>` `--goals` `--drivers` |
| `replay --late` | no | Checks response timing (on the record's paths) | `<record.json>` `--forms late-response,reversed,double-action,navigate-away,lagged` `--goals` `--only` `--drivers` `--all` `--each` |

All take the form `npx detour <command> --app <app.mjs> [options]` (when installed in another folder, as in field_plan, `npx --prefix <folder> detour …`). Every command takes `--lang en|ja`, and `detour --help` lists the commands. In `replay`, runs are chosen with `--only` (the run number), `--goals` and `--drivers`. An option the command does not use stops it with a list of the ones it takes. `--latency` adds delay (milliseconds) to the network (kept in the record; a replay uses the same delay). By default `replay --late` uses only the reaching runs (`--all` adds those that did not reach), and runs a path only once (`--each` runs each). Given a `fuzz` record, it uses only the segments that contain a writing step not seen in earlier segments, cut after that step.

## 6. Reading the results

### Outcome of each run

| Outcome | Meaning |
|---|---|
| `reached` | Reached the goal |
| `stuck` | Got stuck (5 steps in a row with no change on screen, the same screen 5 times, and so on) |
| `limit` | Did not reach within the step limit (`--steps`) |
| `blocked` | Jev answered that it cannot go on |
| `failed` | Jev answered that the app reported it could not do or save something (or broke). At the end, the step before and the screen's text are listed for that run. A failure that the app catches and shows in a dialog does not show among the anomalies, so it is found here. It is Jev's report, so check it before filing an issue |
| `jev:kind` | Stopped by trouble on Jev's side (network and the like). Not counted as lost |
| `tool-error` | Stopped by a fault of this tool (a wait running out, a reading failure). Not counted |

### The table per goal

For each goal: runs that reached, steps in reaching runs, lostness, steps with no change on screen, and the number of times no element matched.

- **Lostness** is how much the same screens were revisited. 0 is not lost; closer to 1 is more lost.
- A goal with many **no matching element** means the element Jev is looking for is not on screen under that name (in field_plan's g6, Jev could not connect the element that deletes a planting with the dialog for entering work).
- A **goal with a large gap between runs with and without look-around** is one whose place is hard to find. A goal not reached even with look-around has something confusing inside the place (elements in a dialog, notices), or the app failed (see "Failures shown by the app" at the end, and the milestone table).
- The milestone table shows, per goal, which conditions were met even in runs that did not reach. Compare before and after a version or a fix with this table rather than with the number of runs that reached.

When random steps were run too (`--drivers jev,random`), these readings are also shown:

- A **goal reached more than half the time even at random** is easy. Do not weigh Jev's numbers for it the same as for other goals.
- A **goal Jev reaches more often** is one where reading the screen helps.
- A **goal neither reaches** has something missing from the accessibility tree, or is hard. Look at unnamed elements in the survey, and at the screenshots.
- A **goal Jev reaches less often than random steps** has element names or ordering that lead Jev the wrong way. As a clue to confusing UI, this is the most worth looking at.

### Anomaly findings

| Kind | Class | Meaning |
|---|---|---|
| `exception` | anomaly | An uncaught exception on the page |
| `http` | anomaly | The server returned 5xx |
| `app-error` | anomaly | New text reporting an app failure appeared (the parts' `failureText`) |
| `reload-data` | anomaly | Data changed on reload |
| `undo-wrong`, `redo-wrong` | anomaly | After undo or redo, the data does not match before or after |
| `cancel-data` | anomaly | Data changed although the dialog was closed with Escape |
| `input-changed` | anomaly | A typed value was silently rewritten after network traffic (a background response overwrote it, for example) |
| `console` | note | A console error |
| `browser-dialog` | note | A browser dialog (alert, confirm) opened. The tool presses OK and passes the dialog's text to Jev as a notice on the next screen |
| `new-tab` | note | A new tab opened. If it is the app's origin, the tool reopens it in the same tab (it cannot go back to the original tab) |
| `reload-screen`, `cancel-screen` | note | After reload or Escape, the screen differs from before (often something that was open has closed) |
| `undo-none` | note | Undo did not change the data |

An anomaly is a strong suspicion of a bug in the app. A note is not necessarily a bug, so look at the record and judge. In an app without `snapshot`, the data findings (`reload-data`, `undo-*`, `cancel-data`) do not appear.

### Wide search results

At the end, `fuzz` shows the list of anomalies and "Shrunk anomalies". Each shrunk anomaly has a heading line, a calls line (for exceptions), and the steps it needs, in that order.

```
Shrunk anomalies:
- exception: Cannot read properties of null (reading 'split'): segment 55 (fast) step 16 → shrunk to 12 steps (23 runs). occurs at human pace too. Recorded as run 55m
    calls: formatDay log-view.js:97 ← log-view.js:1340 ← Array.map (<anonymous>) ← linkSection log-view.js:1339 ← renderDialog log-view.js:890 ← …
    1. tap [e5] button "日記"
    2. tap [e4] button "日程"
    …
```

The end of the heading line suggests the order to fix in.

| Heading line | Meaning | Order to fix |
|---|---|---|
| occurs at human pace too | The shrunk steps also brought it at human pace (waiting after each step until the screen has not changed for 750 milliseconds) | Fix first. A person clicking normally can cause it |
| does not occur at human pace, but does when responses are late (form names) | It appeared in a form of `replay --late` ("Response timing check") | Fix next. Slow connections and fast clickers can cause it |
| only when fast (reason) | It appeared neither at human pace nor with late responses | Can wait. But if the reason is that replay --late did not run, it just was not checked. Look at the steps and try them yourself at human pace |
| only when the wait for the screen to settle is short | Found in normal or checking segments, and not at human pace | Same as only when fast |
| Rerunning the same N steps did not bring it back (that run only; not shrunk) | Rerunning the segment where it was found did not bring it back | Build steps yourself from the record's steps and the calls line, and check. Common for anomalies that depend on timing when clicking fast |
| occurred on opening | It appeared just by opening the segment | Data carried over from the previous segment was already broken. Look at the previous segment's steps |

- The calls line lists the functions being called when the exception happened, up to 12 frames from the inside. Even exceptions with the same first line happened on different paths if their calls lines differ.
- Of anomalies with the same signature (the same kind and first line with numbers and IDs masked), only the first is shrunk.
- A shrunk run goes into the record as a run with `m` after the segment number. `replay <record.json> --drivers fuzz --only 55m` replays it at human pace. A segment with carried-over data also has its starting data in the record, and shrinking and replaying open with that data.
- The notes lines (console errors, new tabs and the like) are not necessarily bugs (the "Anomaly findings" table).

### Response timing check

For each run, it first runs twice without holding responses (the controls), and compares only what was the same in both. Then it tries five forms on the steps they fit. For each form, it shows the steps tried and what happened there ("handed over 2 responses after typing", "cannot be pressed" and so on).

| Form | Kind | Class | Meaning |
|---|---|---|---|
| Hand responses over after typing | `input-changed` | anomaly | A response arriving after typing silently rewrote the typed value |
| Same | `input-changed-notified` | note | It rewrote it, but a notice (a screen reader announcement) appeared at the same time |
| Same | `input-recreated` | note | The field was rebuilt on the response, and the value vanished |
| Reverse the order of responses | `stale-response` | anomaly | When an old response arrived later, the screen after the step changed (an old search result overwrote a newer one, for example) |
| Press again while waiting | `double-action` | anomaly | Pressing again while waiting for the response changed data more than one press does (or wrote something different from one press: subtracting a count twice, for example) |
| Same | `repeat-write` | note | Pressing twice while waiting wrote twice, but pressing twice after waiting writes the same (a step that writes on every press, like an add button; not a double) |
| Move away while waiting | `write-mismatch` | anomaly | Moving to another screen while waiting for a save changed data only partly (a different number of rows, or the same number with different content) |
| Same (and press again) | `data-unsteady` | note | A content-only difference that did not appear when checked again, or also appeared in the controls (fields an app writes with random values, for example; not comparable) |
| Same | `write-lost` | note | Moving away saved nothing (the same as a cancel; the data is not left half-done) |
| Same | `late-screen` | note | The screen moved to changed from a response to the previous screen that arrived later |
| Delay responses by one step | `exception` and the like | anomaly | With every step's responses handed over after the next step, exceptions, 5xx and the like appeared that did not in the controls (it breaks when the next step comes before the response) |

- "No steps fit" means the path had no step on which the form could be tried (no typing step with 2 or more requests, for example). It does not mean there are no anomalies.
- "Cannot be pressed (disabled or hidden)" means double presses are guarded against.
- What was written is compared only in fields that were the same in both controls. Fields that change every run, such as IDs and creation times, drop out. Comparing data needs the parts' `snapshot`.
- Exceptions, 5xx and the like that did not appear in the two controls are also findings.

### Survey assessment

| Line | What to look at when it is △ |
|---|---|
| Kinds of screen | If only one, `fresh` or `ready` does not fit. Check in the screenshot that the first screen is shown |
| Unreadable iframes | A tool error. Jev cannot see the elements inside |
| Elements without a name | If a goal needs the element, add a name to the app (`aria-label` and the like), or read that goal's result as including confusion from the missing name (do not compare it with other goals on the same scale). Use the `data-testid`, `title` and nearby text shown to find where to fix |
| Failed actions (guide 5%) | The tool's way of telling unclickable elements does not fit how the app layers elements. Look at the reasons (covered, not visible) and examples |
| Elements that cannot be located (guide 0) | A tool error. The tool's reading of the accessibility tree does not fit the app |
| Elements excluded as covered | If any could be clicked in the trial click, the check excludes too much (hiding correct steps from Jev) |

"Actions whose value did not fit the field" (text in a number field, a value not among a select's options, and so on) come from the survey typing goal values at random. They are not counted as failures but listed separately, and do not affect the assessment.

## 7. Troubleshooting

| What happened | What to check |
|---|---|
| `playwright-core not found` | Whether it is installed where detour-test is, or globally. If elsewhere, `DETOUR_PLAYWRIGHT`. If you use a version manager (fnm and the like), whether Node is the same version you installed it with |
| `Cannot start Chrome` | Whether Google Chrome is installed. If elsewhere, `DETOUR_CHROME` |
| The command lists missing parts of the app | Add the listed parts to `app.mjs` (4.2) |
| The wait runs out on the first screen | Whether the app is up. Whether the element `ready` waits for really appears |
| A replay says the first screen differs from the record | The differing lines are shown; check for notices and the like. Numbers and IDs are masked in the comparison, even for apps whose data changes every time |
| Stopped by trouble on Jev's side (`jev:kind`) | The key, the network. `jev:rejected` is a mistake in the key or the request, or HTTP 402 (out of TypeSafe credits; the message says so), and it stops without running the remaining runs. The finished runs stay, as the record is written after each run; after fixing the cause, `--resume <record>` runs only the remaining runs (README, "Resuming a stopped run") |
| Worried about cost | `verify`, `replay`, `fuzz` and random steps do not call Jev. Run Jev with narrowed `--goals` and `--runs` |
| In `replay --late`, every form has "no steps fit" or "no requests waiting for a response" | The app does not talk to a server (it works inside the browser), or the path is short. Use records of other goals too, or runs that did not reach with `--all` |

## 8. Decide before running

**Do not run it on a production environment or on data in actual use.** Use it in a test environment or with a test account, filled with made-up data. The tool does not choose what is sent, does not tell whether data is real, and does not stop you from running it. Check and decide these before running:

- **What is sent to Jev**: on every step, `scenario` and `chaos` send the screen's accessibility tree and text (including the data shown on screen and the values typed) to Jev (TypeSafe's service). When you use a copy of real data, too, decide whether it may be sent against your agreements with the data's owners and your contract with TypeSafe. The other commands do not call Jev, and the tool sends nothing out.
- **Data changes**: every command except `compare`, including the `verify` checks, really operates the app. `fuzz`, the detours of `chaos`, the look-around and the survey also press delete buttons. The tool does not restore the data it changed. To start each run from the same state, an environment where data can be loaded again (a demo, a test account, seed data) suits best.
- **Jev's key**: Jev is used with your own key and your contract with TypeSafe. Pass the key once, on the command line. Do not write it into a repository, a config file or a record.
- Do not write passwords for apps that need login into the repository either.
- Records (`runs/`) keep screen names and typed values. Look at their content before sharing them.
- Random steps and detours also press links on the screen that go outside. The tool does not choose where links go. For screens with links that must not be pressed (production environments, payments, sending email and so on), block outside traffic in the parts, or leave those screens out of the run (4.1).
