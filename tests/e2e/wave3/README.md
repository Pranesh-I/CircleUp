# Seven services together

`node tests/e2e/wave3/run.mjs [pytest args]` runs the real servers of Group, Location, Media, Expense, Event, Notification and Call over
mTLS, with real PostgreSQL, Redis and object storage. They call each other as in production, with the real lists of allowed callers.
Fakes: Identity, LiveKit's server and the push provider. Everything is disposable, and the development stack is untouched. It takes
about one minute after the image is built, and is not part of CI.

| Test | What it proves |
| --- | --- |
| An event | Reminds those who come, then rings every member once into one call |
| A removed member | Is out of the call, the map, photos and events within 5 seconds, hears nothing new of an event, and can still settle a debt |
| Notification or Call is down | Messages and calls wait and arrive exactly once |
| A suspended group | Its call ends, its events call and tell nobody, and debts can still be settled |
| Calls switched off | The running call ends, and an event that should call notifies instead. Photos go on |
| Accounts cannot be checked | Everybody is out of the call, and nothing is allowed until they can be checked again |
| A suspended account | Is out of its call. The others go on |

Timed jobs run when a test says so, and time passes by moving an event's times in the database. The leases run by themselves.

Not covered: the gateway, the real Identity service, RabbitMQ and the finished images (CI's `verify-stack.mjs` starts those), real
sound and video (`docs/status/feat-call.md`), browsers and phones, and many people at once (CU-162).
