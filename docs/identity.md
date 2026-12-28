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

Anybody with a verified address can register (CU-219). An invitation to an organization is optional. An operator can still make one:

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

- **Registration** needs a sign-in with a verified email or phone, and an age that meets the global and
  regional rules. With an organization's invitation, the verified address must be the invited one, and the
  rules of the organization count too. A forwarded invitation does not work.
- **Access tokens:** signature, issuer, expiry, `token_use` and `client_id` are checked. Signing
  out everywhere refuses all sign-ins from before that moment, also after a token refresh.
- **Roles** are read from the database on every request. A removed administrator has no rights
  from the next request on.
- **The last administrator** cannot leave, step down or be removed. Suspended ones do not count.
- **Organization administrators** see names and status of their members, not their contacts or
  other organizations. Someone else's organization looks like one that does not exist.
- **Messages** (invitations and codes) go through Notification. Until that service is built,
  creating an invitation or a code fails with 503 and stores nothing; use `operator invite`.

## Contact references

A group invitation can be addressed to an email or phone number. Group must know whether it is meant for the person
who is signed in, but should not learn that person's addresses. So Identity turns an address into a **reference**:
32 bytes, HMAC-SHA256 of the normalized address under a key that only Identity has.

| Step | Group calls | Then Group |
| --- | --- | --- |
| Somebody invites an address | `GetContactReference(kind, address)` | Stores the reference with the invitation |
| Somebody looks for, accepts or declines invitations | `GetMyContactReferences()` | Compares them with the stored one. No match: answers as if the invitation did not exist |

**Why not another way.** `GetDeliveryContacts` would show Group every account's addresses. A key in Group, as planned
first, does not work: Identity could not calculate the same hash. A plain hash without a key can be guessed from a
stolen database. Sending all open invitations to Identity would not scale and would show it who invites whom.

**Who may ask.** Only `group-svc`, by its certificate, and only for a user whose signed principal it passes on. There is
no account ID in the request. Identity reads the account again and refuses it if it is not active. Only verified
contacts count.

**Against guessing**

- `GetContactReference` never looks up whether an account has the address, so its answer and timing do not tell.
- A stolen Group database does not reveal addresses: without the key, references cannot be guessed.
- Neither method logs, stores or publishes an address. Calls are logged by method, workload and result.
- Group must limit how many addressed invitations one person can create, and give the same answer for an invitation
  that is not theirs and one that does not exist (CU-054).

**Remaining risk.** A compromised Group could ask for the references of guessed addresses and compare them with those of
people who use it at that moment. It needs a signed principal, which lives 60 seconds, and one logged call per guess.
Group also sees the invited address itself while it sends the notification; it must delete it afterwards and keep only a
masked hint. The same address has the same reference in every group.

**The key.** `bootstrap-secrets.mjs` makes `identity_svc_contact_reference_key.txt` and never replaces it. Only
`identity-svc` mounts it. If it is lost or changed, addressed invitations that are still open match nobody and must be sent
again; they live at most 7 days. Accounts and contacts are not affected. A leaked key alone reveals nothing; together with
Group's database it allows guessing, so then replace the key and withdraw open addressed invitations.

## Settings

| Variable | Default |
| --- | --- |
| `COGNITO_ISSUER`, `COGNITO_MOBILE_CLIENT_ID`, `COGNITO_WEB_CLIENT_ID` | Empty |
| `CIRCLEUP_ORGANIZATION_INVITATION_DAYS` | `7`, approved |
| `CIRCLEUP_PUBLIC_REGION` | `IN`: whose rules count for people who register without an organization |
| `CIRCLEUP_CONTACT_CODE_MINUTES` | `10`, approved |
| `CIRCLEUP_CONTACT_REFERENCE_KEY_FILE` | Empty: contact references are refused. Compose sets it |

## Not built

- `DeleteMyAccount` erases Identity's own data at once and collects the reports of the other services
  ([domain events](domain-events.md#account-deletion)). **The sign-in at Cognito is not deleted automatically:**
  Identity has no right to do that. An operator deletes it and confirms it with
  `python -m identity_svc.operator confirm-sign-in-deleted --account <ID>`; `deletions` lists what is still open.
  Until then only the sign-in's ID is kept, so that the person stays locked out.
- Suspension blocks the account at once and stores requests that end its sharing and calls. Location and Call do not
  answer them yet, so they wait in the `job` table and are repeated.

## Test

```sh
node scripts/test/run.mjs services/identity-svc
node --test services/identity-svc/cognito/configure.test.mjs services/identity-svc/cognito/verify-sign-in.test.mjs
```
