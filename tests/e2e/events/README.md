# Dead letters on the real broker (CU-052)

```sh
node tests/e2e/events/run.mjs   # one to two minutes; --no-build reuses the last images
```

Three events fail in Identity. The check reports them, `scripts/infra/dead-letters.mjs` sends them again, and
each is applied once. It uses its own Compose project and the image names `circleup-e2e/*:test`, and removes the
project afterwards. It needs Docker and the
[local secrets and certificates](../../../docs/infrastructure-bootstrap.md). CI does not run this test.
