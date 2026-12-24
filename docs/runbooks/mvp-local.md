# Run the MVP locally (CU-049)

What the MVP can do: sign in, activate an account by invitation, create a group, share a link, join, and see
the members. This guide is for a developer computer. Nothing here is a production setup.

## Start it

You need Docker Desktop, Node.js 22.12 or later, and Git. Keep the repository at a short path on Windows.
Run everything from the repository root.

1. Create the local passwords and certificates. Existing ones are kept.

   ```sh
   node scripts/infra/bootstrap-secrets.mjs
   ```

2. Copy `.env.example` to `.env` and set `COGNITO_WEB_CLIENT_ID` to the ID of the client `circleup-dev-web`
   ([how to get it](../identity.md#turn-on-sign-in)). The ID is not secret.
3. Start the data stores, then create databases, roles, queues and tables. All of this can be repeated safely.

   ```sh
   docker compose --env-file .env -f infra/compose/compose.yaml up -d --wait
   node scripts/infra/provision-databases.mjs
   node scripts/infra/provision-broker.mjs
   docker compose --env-file .env -f infra/compose/compose.yaml --profile services build
   docker compose --env-file .env -f infra/compose/compose.yaml --profile migrate up
   ```

   Every migration job must end with `exited with code 0`.
4. Start the gateway and the eight services.

   ```sh
   docker compose --env-file .env -f infra/compose/compose.yaml --profile services up -d --wait
   ```

   This also starts object storage. Media does not use it before Wave 2; `node scripts/infra/provision-object-storage.mjs` prepares it.
5. Build and start the web app. It has no Compose entry yet, so it joins the network by hand. Use the client ID from step 2.

   ```sh
   docker build -f tests/e2e/mvp/Dockerfile -t circleup-web:local .
   docker run -d --name circleup-web --restart unless-stopped --network circleup_edge_net -p 127.0.0.1:3000:3000 \
     --cap-drop ALL --security-opt no-new-privileges:true --memory 768m \
     --mount type=bind,source="$PWD/infra/compose/secrets/pki/runtime/ca.crt",target=/run/ca.crt,readonly \
     -e NODE_EXTRA_CA_CERTS=/run/ca.crt -e APP_ORIGIN=http://localhost:3000 -e GATEWAY_URL=https://api-gateway:8080 \
     -e OIDC_ISSUER=https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_vpSKW3G8p -e OIDC_CLIENT_ID=<client ID> \
     circleup-web:local npx next start --hostname 0.0.0.0 --port 3000
   ```

   In Git Bash on Windows, put `MSYS_NO_PATHCONV=1` before `docker run` and write the source path as `C:/...`.
6. Open <http://localhost:3000>. For the first organization, invitation and administrator, follow
   [identity.md](../identity.md#first-organization-and-administrator). The registration link is
   `http://localhost:3000/onboarding#<token>`.

## Show it without Cognito

`node tests/e2e/mvp/run.mjs` runs the whole journey with a sign-in stand-in, in a Compose project of its own, and
removes it afterwards. See its [README](../../tests/e2e/mvp/README.md).

## Demo

| Step | What people see |
| --- | --- |
| 1. The owner opens the registration link and signs in | ![Sign in](images/1-sign-in.png) |
| 2. Name, date of birth and invitation | ![Activate](images/2-activate.png) |
| 3. The profile with the verified address | ![Profile](images/3-profile.png) |
| 4. Somebody under 18 is refused | ![Too young](images/4-too-young.png) |
| 5. The owner creates a group and copies a link | ![Invitation link](images/5-invitation-link.png) |
| 6. The invited person sees who invited them | ![Invitation](images/6-invitation.png) |
| 7. Both are members and the group is active | ![Group](images/7-group.png) |
| 8. A full group admits nobody else | ![Group full](images/8-group-full.png) |

The pictures come from the automated journey. The people and links in them no longer exist.

## Operate it

| Task | How |
| --- | --- |
| Is everything healthy? | `docker compose -f infra/compose/compose.yaml --profile services ps`: every row says `healthy` |
| Follow one request | Every error page and response has a request ID. Search for it: `docker compose -f infra/compose/compose.yaml --profile services logs \| grep <request ID>` |
| Stop, and keep all data | `docker compose -f infra/compose/compose.yaml --profile services stop` and `docker rm -f circleup-web` |

**Never add `-v` to `down` on the development project.** It deletes the databases.

| Symptom | Likely cause |
| --- | --- |
| Every sign-in is refused | `COGNITO_ISSUER` or `COGNITO_WEB_CLIENT_ID` is empty in `.env`, or Compose was started without `--env-file .env` |
| The web app says that CircleUp is temporarily unavailable | The gateway or Identity is not healthy, or Identity cannot reach Cognito |
| Everybody is signed out | The web app was restarted. Sessions are only in its memory |
| "We could not reach" or certificate errors when Node runs directly on Windows | Some antivirus programs replace TLS certificates. Run the web app in Docker, as above |
| Docker reports an I/O error for a mounted file | The path is too long. Move the repository to a shorter one |
| Group pages answer 501 | The images are older than the merged Group service. Repeat steps 3 and 4 |

## Test outcomes

They are recorded in [feat-mvp-gate.md](../status/feat-mvp-gate.md), with dates, commits and failures.

## Known missing features

| What | Effect |
| --- | --- |
| Notification (CU-091 onwards) | No email is sent. Adding an address and inviting people to an organization through the API answer 503. An operator creates invitations instead |
| Listing and withdrawing group invitations (no task) | A link works until it is used or 7 days have passed |
| Group invitations by email or phone | Not built (CU-054). Identity's part [exists](../identity.md#contact-references) |
| Leaving a group, transferring ownership, closing a group (Wave 2) | Not in the web app and not built. An owner can remove a member through the API |
| Deleting an account (no task) | Answers `NOT_IMPLEMENTED` |
| Locations, photos, expenses, calls, events (Waves 2 and 3) | The services run, but every method answers 501 |
| Admin portal and mobile app (Wave 4) | Not built |
| Web app container in Compose, sessions that survive a restart (no task) | Started by hand; a restart signs everybody out |

Before a public launch: OPEN-21 (trust between services) must be settled, and somebody independent must review the
code. Both are open.
