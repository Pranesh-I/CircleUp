# CircleUp parallel execution plan

Status on 22 Dec: CU-001 to 012 done, 013 in progress, 160 open. Target 27 Dec, review 28 Dec.

## Branch flow

Task branches start from `release/v1.0.0` and PR into `release/v1.0.0`. Move `release/v1.0.0` to `main` only after a wave passes its tests.

## Rules for every Claude Code chat (copy into CLAUDE.md on release/v1.0.0)

- Work only on the task IDs assigned to you, in order, and only in your own folders.
- One commit per task, message starting with the ID (e.g. `CU-021: add user model`).
- A task is Done only when its acceptance criteria are met and its tests ran and passed. Otherwise report it as open, with the reason.
- While working, run the tests for what you changed, once. Run the full suite once before opening the PR. Do not rerun passing tests unless the code changed.
- Before starting, say your plan in a few sentences, then continue without waiting. Give a short update at each major step.
- Finish every assigned task you can. Report minor issues and carry on. Ask first before anything destructive, a shared-file change, or anything costing money.
- Shared files (protobufs, gateway OpenAPI, Compose, shared library, CI) are frozen after Wave 0. If you need a change, stop and tell me.
- Never commit secrets or certificates.
- Do not edit the Excel tracker. Log each task's status in `docs/status/<branch-name>.md`.
- If a provider or credential is missing, build behind an interface with a fake and mark the task blocked.
- Push and open a PR after each small group of tasks.

## Order of work

Finish and merge each wave before starting the next. Tracks inside a wave run in parallel.

| Wave | Day | Track A | Track B | Track C |
|---|---|---|---|---|
| 0 | 22 | CU-013 to 019, 147 (one chat only) | - | - |
| 1 | 23 | Identity: 020-024, 025-026, 027-031 | Group: 032-040 | Web: 041-046 |
| Gate | 23 night | One chat: 047-052 | - | - |
| 2 | 24 | Group and rules: 054-066 | Location: 067-074 | Media: 075-084 |
| 3 | 25 | Expense: 085-090; Notification: 091-094, 107 | Event: 095-099, 106 | Call: 100-105, 108-109 |
| 4 | 26 | Web: 110-118, then Admin: 135-140 | Mobile: 119-134 | DevOps: 053, 141-146, 148-153 |
| 5 | 27 | QA: 154-160 | Security and resilience: 161-166 | Fixes and docs: 167-172 |

Group (Track B, Wave 1) codes against the Identity protobuf with a fake until Identity is merged.

## Setup (after Wave 0 is merged)

```bash
git clone <repo-url> circleup1
git clone <repo-url> circleup2
git clone <repo-url> circleup3
```

Open each folder in its own VS Code window and run `claude` in its terminal. Copy `.env` and local certificates into all three. Run the full Compose stack in only one folder at a time.

## Branches per wave

| Wave | circleup1 | circleup2 | circleup3 |
|---|---|---|---|
| 1 | feat/identity | feat/group | feat/web |
| 2 | feat/group-rules | feat/location | feat/media |
| 3 | feat/expense-notify | feat/event | feat/call |
| 4 | feat/web-admin | feat/mobile | feat/devops |
| 5 | qa/e2e | qa/security | qa/fixes-docs |

Start each wave in each folder (after the previous wave and Gate are merged):

```bash
git checkout release/v1.0.0 && git pull
git checkout -b <branch>
```

In Wave 3, Event and Call use a fake notification interface until Notification is merged.

## Model settings

In Claude Code, pick Opus 5.6 with `/model claude-opus-5-6`. Keep effort at the default, medium. Start a fresh chat for each track and wave.

## Prompt for Wave 0

> **Goal:** build the shared foundation so three parallel branches can work without changing each other's files.
> **Tasks:** CU-013 to 019 and CU-147, rows below. Include protobufs and gateway routes for all eight services.
> **Done when:** every row's acceptance criteria are met, tests and builds pass from a clean clone, and each status is logged in `docs/status/`.
> Read CLAUDE.md first. How you implement it is up to you.
> [paste the rows]

## Prompt for each parallel chat

> **Goal:** deliver the [NAME] track, working end to end on this branch. Two other chats are working in parallel on other tracks.
> **Tasks:** [IDs], rows below. **Your folders:** [PATHS].
> **Done when:** every row's acceptance criteria are met, the full test suite passes, statuses are logged in `docs/status/`, and a PR into `release/v1.0.0` is open.
> Read CLAUDE.md first. Where another track isn't merged yet, use a fake behind the agreed contract. How you implement it is up to you.
> [paste the rows]

## Prompt for the Gate and QA chats

> **Goal:** prove the merged `release/v1.0.0` branch works. Run [IDs], rows below, against it.
> **Done when:** each check passes with evidence, or has a written defect with steps to reproduce. Fix what blocks the next wave and report the rest.
> [paste the rows]

## Merge routine

1. In one folder, run tests, push with `git push -u origin <branch>`, open a PR into `release/v1.0.0` and merge it.
2. In the other two, commit, then run `git fetch && git merge origin/release/v1.0.0` and rerun tests.
3. Repeat for the next branch.

## If you fall behind, protect in this order

1. CU-013 to 050: sign-in, profile, group, invite (the MVP).
2. Backend and web for the other features.
3. Admin portal.
4. Mobile, AWS staging and load testing.

Never mark skipped work as Done.
