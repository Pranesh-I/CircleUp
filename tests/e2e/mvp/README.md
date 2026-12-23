# MVP journey (CU-047, CU-048)

Runs the production build of the web app with the real gateway, Identity, Group, PostgreSQL and
RabbitMQ in its own Compose project, and removes it afterwards. A local OIDC provider stands in for
Cognito, so this does not test Cognito itself.

```sh
npm --prefix apps/web ci                              # once
npm --prefix apps/web exec playwright install chromium # once
node tests/e2e/mvp/run.mjs                            # about 6 minutes; --no-build reuses the last images
node tests/e2e/mvp/run.mjs --screenshots <folder>
```

It needs Docker and the [local secrets and certificates](../../../docs/infrastructure-bootstrap.md), and the
free ports 3210, 4443 and 8090 on this computer. The images are named `circleup-e2e/*:test`, so the
development images `circleup/*:dev` are not replaced.

On Windows, keep the repository at a short path: Docker Desktop cannot mount files at very long ones. All TLS
connections that are verified stay inside Docker, because some antivirus programs replace certificates.
CI does not run this test.
