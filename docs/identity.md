# Identity service (CU-020 to CU-031)

Identity owns accounts, verified contacts, organizations and roles. The contract is
[identity.proto](../proto/circleup/identity/v1/identity.proto). How other services learn who
is calling is in the [gateway guide](gateway.md#authentication).

## Turn on sign-in

1. Start an AWS session with MFA ([guide](aws-development.md)) and look at what would change:

   ```sh
   node services/identity-svc/cognito/configure.mjs
   ```

2. Run it again with `--apply`. It creates the web client `circleup-dev-web` and prints its ID.
3. Copy `.env.example` to `.env`, add `COGNITO_WEB_CLIENT_ID`, and start the stack with
   `docker compose --env-file .env -f infra/compose/compose.yaml --profile services up -d`.

Without `COGNITO_ISSUER` the service runs but refuses every sign-in. It needs to reach Cognito
over HTTPS to read the signing keys and, for a new user, the verified contacts.

### Check a real sign-in

```sh
node services/identity-svc/cognito/verify-sign-in.mjs
```

It prints a sign-in link, and then checks that the running stack accepts the genuine access token and
refuses a missing, malformed, changed or wrong one. Port 3000 must be free. With `--register` it also
asks for an invitation and creates the account; `--grant-admin` then makes it a platform administrator.
It never shows or stores a token.

## First organization and administrator

Registration needs an invitation, and an invitation needs an organization. An operator starts:

```sh
alias operator='docker compose --env-file .env -f infra/compose/compose.yaml --profile services run --rm --entrypoint python identity-svc -m identity_svc.operator'
operator create-organization --name "Pilot" --region IN
operator invite --organization <organization ID> --email ann@example.com
```

`invite` prints a token once; hand it over privately. After that person has registered:

```sh
operator grant-platform-admin --account <account ID>
```

A platform administrator then appoints organization administrators through the API.

## Rules worth knowing

- **Registration** needs a sign-in whose verified email or phone is the invited one, and an age
  that meets the global, regional and organization rules. A forwarded link does not work.
- **Access tokens:** signature, issuer, expiry, `token_use` and `client_id` are checked. Signing
  out everywhere refuses all sign-ins from before that moment, also after a token refresh.
- **Roles** are read from the database on every request. A removed administrator has no rights
  from the next request on.
- **The last administrator** cannot leave, step down or be removed. Suspended ones do not count.
- **Organization administrators** see names and status of their members, not their contacts or
  other organizations. Someone else's organization looks like one that does not exist.
- **Messages** (invitations and codes) go through Notification. Until that service is built,
  creating an invitation or a code fails with 503 and stores nothing; use `operator invite`.

## Settings

| Variable | Default |
| --- | --- |
| `COGNITO_ISSUER`, `COGNITO_MOBILE_CLIENT_ID`, `COGNITO_WEB_CLIENT_ID` | Empty |
| `CIRCLEUP_ORGANIZATION_INVITATION_DAYS` | `7` (not decided yet) |
| `CIRCLEUP_CONTACT_CODE_MINUTES` | `10` (not decided yet) |

## Not built

- `DeleteMyAccount` returns `NOT_IMPLEMENTED`. It needs the erasure reports of all services.
- Suspension blocks the account at once, but does not yet call Location and Call (CU-062).

## Test

```sh
node scripts/test/run.mjs services/identity-svc
node --test services/identity-svc/cognito/configure.test.mjs services/identity-svc/cognito/verify-sign-in.test.mjs
```
