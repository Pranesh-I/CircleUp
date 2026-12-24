# Group, Location and Media together

`node tests/e2e/wave2/run.mjs [pytest args]` runs the real servers of the three services over mTLS, with Location's worker code, real
PostgreSQL, Redis and object storage. Only Identity is a fake. Everything is disposable, and the development stack is untouched. It
takes about two minutes and is not part of CI.

It proves, against the approved limit of five seconds, that a member who is removed or suspended, a suspended group, a group that became
too small, and a feature that was switched off lose access in **both** services, and that nothing is allowed while accounts cannot be
checked.

Not covered: the gateway, the real Identity service, the event broker and the finished images. CI's `verify-stack.mjs` starts those.

## How many people can share at once

Location asks Group once a second about everybody who is sharing, in questions of 500, and waits one second for each answer. A
session without a good answer for three seconds ends. That is the safe side, but it ends the sharing of people who did nothing.

Measured on 24 December 2026 on one busy development computer, with **all services in one Python process**, for 1,000 people:

| Run | Slowest complete check | Result |
| --- | --- | --- |
| 1 | 1.00 s | All kept sharing |
| 2 | 1.39 s | Two questions failed, and most sessions ended |
| 3 | 0.85 s | All kept sharing |

The usual time is 0.3 to 0.6 s, nearly all of it processor time of Python and little of it the database. Part of the cause: **protobuf
runs in its pure Python version** in every service image, because its fast version is published for glibc and not for Alpine (musl).
The test here uses 200 people, which says nothing about more. Before CU-162 is decided, measure with separate processes, and compare
an image with the compiled protobuf.
