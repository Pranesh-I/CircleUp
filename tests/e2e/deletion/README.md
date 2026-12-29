# Deleting an account with all services

`node tests/e2e/deletion/run.mjs [--no-build]` deletes a test account through the gateway, with all eight real services, PostgreSQL, RabbitMQ, Redis and
object storage in their own Compose project. Everything is removed at the end. About 7 minutes on the demo laptop, and not part of CI.

It checks that access ends at once, that all seven services report, that owned groups are passed on, that debts stay exact, and that a dump of every database
holds neither the name, the address, the texts nor the push token of the person. The same search finds them before the deletion.

Needs Docker, the [local secrets and certificates](../../../docs/infrastructure-bootstrap.md), the images `circleup/*:dev` as a base (nothing is downloaded, and they are not
changed), and `circleup-e2e/web:test` from the [MVP journey](../mvp/README.md) as the stand-in for Cognito.

Not covered: photos, calls with LiveKit, the real Cognito, and databases with old data.
