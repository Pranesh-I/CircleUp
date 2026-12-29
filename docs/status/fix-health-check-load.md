# Status: fix/health-check-load

No task of its own. It belongs to CU-105 (removing people from calls) and CU-117 (calls on the web), whose status it does not change.

| Work | Status |
| --- | --- |
| Health checks no longer slow down the permission checks of calls | Configuration DONE. Effect on the running stack: OPEN, to be measured after the update |

## What was found, 25 December 2026

People fell out of calls after 3 to 19 seconds on the demo laptop. In every case their seat ended because its lease was not renewed within 3 seconds.
Two things slowed down Group's answers:

- An Android build that used the whole processor. One call still ended after 3 seconds without it.
- The health checks. Eight services, the gateway and RabbitMQ were checked at almost the same time, again and again about 20 seconds apart. One check took
  up to 10 seconds, because it starts Python each time. During these checks Group needed 0.4 to 0.9 seconds for an answer, otherwise about 0.1.

A later call lasted 2 minutes and 41 seconds, until somebody ended it.

## The change

- Services, the gateway, the location worker and RabbitMQ are checked every 60 seconds, not every 10, 15 or 30. While they start, still every 10 seconds.
- Docker therefore needs about 3 minutes to report a service as unhealthy (RabbitMQ: about 5). Compose does not restart unhealthy containers, so
  this changes only what is shown, and how long a start that waits for "healthy" takes after a late failure.
- The lease of 3 seconds stays as it is.

## Checks

- The Compose configuration is valid. Docker applied the new times and kept each image's own check (containers created in a separate project, not started).
