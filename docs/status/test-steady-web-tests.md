# Status: test/steady-web-tests

No task of its own. Only tests of the member app and their fake gateway changed, not the app.

| Test | What was wrong | Status |
| --- | --- | --- |
| `calls.spec.ts`, "explains a full call and one that has ended in the meantime" | After a refusal the page loads the call again. The test ended the call during that, so the button was gone before the next press. It now waits for the page | See the checks |
| `live-stream.test.ts`, "ends when the gateway falls silent or goes away" | The next connection was opened before the fake gateway had noticed that the last one was closed. The limit of 5 seconds was shorter than one wait inside the test | See the checks |
| `live-stream.test.ts`, "writes no position … to the log" | Two connections raced for one planned failure | See the checks |
| Fake gateway | A person who was refused and hung up at once ended the whole test run (`ECONNRESET`) | See the checks |

## Checks, 25 December 2026, Windows, with the whole stack running beside it

- `live-stream.test.ts`: 5 of 5 runs passed. Before the last fixes 3 of 8 runs failed.
- The test in `calls.spec.ts`: 5 of 5 passed one at a time. Of 8 with two at a time, during an installation of packages, 4 failed and the rest did not finish; the
  errors were not kept. Another attempt with two at a time did not finish a test in 115 seconds. The computer was overloaded, so whether a fault remains is decided by repeated runs in CI.
- Lint and types passed. The full check of the web app ran in CI only.
