# CLAUDE.md

## Rules for every Claude Code chat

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
