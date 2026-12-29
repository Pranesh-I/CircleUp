# Start the demo after a restart of the laptop

For Pranesh and Claude. **Used once after a real restart:** on 26 December the laptop switched off by itself at about 10:09.
Docker Desktop was started at 10:14, its engine answered by 10:16, and at 10:19 all five addresses of section 2 answered correctly and port 7881 was open. Sign-in, the phone and a call
were not part of it, so do the whole page once more before 28 December.

Everything runs on the laptop. The phone reaches it through the **USB cable**, so the address of the laptop does not matter.
**The phone's Wi-Fi must be on and connected**, or calls fail (seen on 26 December). It need not be the laptop's Wi-Fi.

## 1. Start (about 5 minutes)

1. Connect the laptop to the internet, and the phone to a Wi-Fi. If the room's Wi-Fi is uncertain, see section 4.
2. Start **Docker Desktop** (Start menu) and wait until it says that it is running, about 2 minutes. It does not start by itself. All services and databases start by themselves.
3. Start the two web servers. They do not start by themselves. In PowerShell:

   ```powershell
   docker start circleup-web-calls circleup-admin
   ```

4. Plug in the phone, unlock it, then set up the connections through the cable. **Again after every time the cable was out:**

   ```powershell
   $adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
   & $adb devices
   foreach ($port in 9490, 9480, 7442, 7881) { & $adb reverse "tcp:$port" "tcp:$port" }
   & $adb reverse --list
   ```

   `devices` must show one line that ends with `device`. If it says `unauthorized`, allow USB debugging on the phone.

5. Sign in again in the browser. A restart of the web app signs everybody out there. The phone stays signed in.

## 2. Check (2 minutes)

```powershell
docker ps --format "table {{.Names}}\t{{.Status}}"
```

21 rows. 16 of them say `(healthy)`. These five have no health check and only say `Up`: `circleup-web-calls`, `circleup-admin`, `circleup-livekit-edge-1`,
`circleup-phone-gateway-edge-1`, `circleup-object-storage-edge-1`. Ten minutes after the start nothing may still say `starting` or `unhealthy`.

```powershell
foreach ($url in "http://localhost:3000/", "http://localhost:3200/", "http://localhost:9490/v1/me", "http://localhost:9480/", "http://localhost:7442/") {
  "$url $(curl.exe -s -m 5 -o NUL -w '%{http_code}' $url)" }
```

| Address | What it is | Right answer |
| --- | --- | --- |
| `localhost:3000` | Web app | 200 |
| `localhost:3200` | Admin portal | 200 |
| `localhost:9490/v1/me` | Gateway, as the phone reaches it | 401, because nobody is signed in there |
| `localhost:9480` | Photo storage | 403 |
| `localhost:7442` | Calls | 404 |

`000` means that nothing answers there.

The sound and picture of the phone need port 7881. All services can be healthy while Docker has not opened it, as on 26 December:

```powershell
docker port circleup-livekit-net-1 7881/tcp
```

Right answer: `127.0.0.1:7881`. If it says "no public port", restart the call server. This ends calls that are running:

```powershell
docker restart circleup-livekit-net-1; docker restart circleup-livekit-1 circleup-livekit-edge-1
```

 Then try it for real: sign in on both, open a group, one short call.

## 3. If something is wrong

| What you see | What to do |
| --- | --- |
| One service is `unhealthy` for more than 10 minutes | `docker restart <name>` |
| The phone loads nothing | The cable. Step 4 again |
| The phone joins a call, then says "We could not connect you to the call" | Turn on the phone's **Wi-Fi**. Then check port 7881, section 2 |
| The phone's map stays empty | The phone has no internet. Everything else goes on working |
| A locked phone does not ring | The laptop or the phone has no internet |
| Sign-in says "temporarily unavailable", or a locked phone does not ring, although there is internet | The antivirus AVG re-signs the connections (seen on 26 December). In AVG, Settings, General, Exceptions must hold `https://cognito-idp.ap-south-1.amazonaws.com/*`, `https://ap-south-1vpskw3g8p.auth.ap-south-1.amazoncognito.com/*` (the web and admin sign-in fetch their tokens there), `https://fcm.googleapis.com/*` and `https://oauth2.googleapis.com/*` |
| Sign-in fails everywhere | The laptop has no internet. The services ask Cognito for its keys |

**Never** use `docker compose down -v`, and never remove a volume: that deletes the data. If a service has to be created again, always use the file `.env`, or
nobody can sign in ([details](../runbooks/mvp-local.md)).

## 4. What needs the internet

| Needs it | Who |
| --- | --- |
| Sign-in (Cognito) | Laptop and phone |
| Map tiles (OpenFreeMap) | Phone and browser |
| Ringing while the app is closed or the phone is locked (Firebase) | Laptop and phone |

Everything else stays between laptop and phone: groups, photos, expenses, events, location, and sound and picture of calls.

**Without the Wi-Fi of the room:** a **second phone** shares its mobile data as a hotspot. The laptop and the demo phone both join it. The cable stays plugged in.
The demo phone with only its own mobile data failed in both calls of 26 December, and with Wi-Fi the call connected. Whether it works while it is the hotspot itself is not known.
**To be tested with the installed release build before 28 December**, with a call of 3 minutes and another Wi-Fi than at home.

## 5. The fallback

Made on 26 December from the version that Pranesh tried with the phone. The folder `C:\CircleUp-demo-files\fallback-26-dec` is on the laptop only, because it holds real data.

| Part | Where | Checked |
| --- | --- | --- |
| Phone app | `circleup-59136a1-photos.apk`, Git tag `demo-fallback-26-dec` | The same checksum as the installed one |
| Services, web and admin | 12 images with the tag `:demo-fallback` | They are the images that ran in the demo |
| 8 databases | One `.dump` each, and `roles.sql` without passwords | Restored into a separate server: every table has the same number of rows |
| Photos | `photos.tar`, 29 files | Restored into a separate storage server on 26 December: all 3 photos and their small pictures could be read, with the right sizes |
| Checksums | `SHA256SUMS` | All right |

**Tried on 26 December in a separate copy of the stack,** made from this backup:

| Step | Result | Time |
| --- | --- | --- |
| Start empty stores, restore the 8 databases | Groups and memberships are the same as in the backup | 65 s |
| Restore the photos | See above | 33 s |
| Migration `0010` and the new Group service | Healthy, all groups and memberships unchanged | 42 s |
| Go back to the old Group service on the changed database | Healthy. It reads, changes and creates groups | 60 s |

**Not tried:** the gateway, web, admin and phone app in that copy, and going back in the running stack. It is little data, on a laptop that was also building the phone app. So
this says nothing about the time for a large database.

1. **Phone app.** `adb install -r` keeps the sign-in, if the new app was signed with the same key. If it refuses, remove the app first and sign in again.

   ```powershell
   & $adb install -r "C:\CircleUp-demo-files\fallback-26-dec\circleup-59136a1-photos.apk"
   ```

2. **Web and admin.** Since 26 December, about 12:00, the new design runs in `circleup-web-calls` and `circleup-admin`. The old ones are stopped and end in `-old`. To go back:

   ```powershell
   docker stop circleup-web-calls circleup-admin
   docker start circleup-web-calls-old circleup-admin-old
   ```
3. **One service**, for example the Group service: give the old image its usual name, then create the service again with the command of the [runbook](../runbooks/mvp-local.md), always with `--env-file .env`.

   ```powershell
   docker tag circleup/group-svc:demo-fallback circleup/group-svc:dev
   ```

   **Since 26 December, about 15:10, the running stack has the Group service and gateway with group settings, and database version `0010`.** To go back to the ones before, in
   Git Bash in `C:\circleup1`. The database stays as it is, because the old service works with it:

   ```sh
   for s in group-svc api-gateway; do docker tag circleup/$s:demo-fallback circleup/$s:dev; done
   docker compose --env-file .env -p circleup -f infra/compose/compose.yaml -f infra/compose/storage-browser.yaml -f infra/compose/livekit.yaml \
     -f infra/compose/livekit-local.yaml -f infra/compose/phone-gateway.yaml -f infra/compose/push.yaml --profile services \
     up -d --no-build --no-deps --wait group-svc api-gateway
   docker stop circleup-web-calls && docker rename circleup-web-calls circleup-web-calls-settings
   docker rename circleup-web-calls-redesign circleup-web-calls && docker start circleup-web-calls   # the new design without group settings
   ```

   The backup from just before that update is in `C:\CircleUp-demo-files\before-settings-26-dec`. It was restored into a separate server, and every table had the same number of rows.

   **Since 26 December, about 20:35, the running stack has chat, group pictures and online status:** new Group service and gateway, web app `circleup-web:chat`, and database
   version `0011`, which only adds. Groups and memberships were the same before and after. To go back to the version before, in Git Bash in `C:\circleup1`. The database stays as it is.
   Going back was not tried for this version:

   ```sh
   for s in group-svc api-gateway; do docker tag circleup/$s:group-update circleup/$s:dev; done
   docker compose --env-file .env -p circleup -f infra/compose/compose.yaml -f infra/compose/storage-browser.yaml -f infra/compose/livekit.yaml \
     -f infra/compose/livekit-local.yaml -f infra/compose/phone-gateway.yaml -f infra/compose/push.yaml --profile services \
     up -d --no-build --no-deps --wait group-svc api-gateway
   docker stop circleup-web-calls && docker rename circleup-web-calls circleup-web-calls-chat
   docker rename circleup-web-calls-forms circleup-web-calls && docker start circleup-web-calls
   ```

   The phone app from before is `C:\CircleUp-demo-files\circleup-new-design.apk`. The new one needs the new services, because a group opens on its chat. The backup from just before
   the update is in `C:\CircleUp-demo-files\before-chat-26-dec`. Its files can be read, but it was not restored as a whole.

   **Since 26 December, about 22:50, the running stack has the account functions CU-200 to CU-207 and Delete account:** all eight services, the gateway, web app `circleup-web:all`, and the
   account database at version `0006`, which only adds two tables. Accounts, groups and memberships were the same before and after. To go back to the version before, in Git Bash in
   `C:\circleup1`. The databases stay as they are. Going back was not tried for this version. **Do not go back after somebody has deleted an account:** that was not tried either.

   ```sh
   S="identity-svc group-svc media-svc expense-svc event-svc location-svc call-svc notification-svc api-gateway"
   for s in $S; do docker tag circleup/$s:before-account circleup/$s:dev; done
   docker compose --env-file .env -p circleup -f infra/compose/compose.yaml -f infra/compose/storage-browser.yaml -f infra/compose/livekit.yaml \
     -f infra/compose/livekit-local.yaml -f infra/compose/phone-gateway.yaml -f infra/compose/push.yaml --profile services \
     up -d --no-build --no-deps --wait $S location-worker
   docker stop circleup-web-calls && docker rename circleup-web-calls circleup-web-calls-all
   docker rename circleup-web-calls-chat circleup-web-calls && docker start circleup-web-calls
   ```

   The phone app from before is `C:\CircleUp-demo-files\circleup-chat.apk`, the new one is `circleup-all.apk`. The backup from just before the update is in
   `C:\CircleUp-demo-files\before-account-26-dec`. Its files can be read, but it was not restored as a whole.

   **Since 28 December, about 08:43, the running stack has the dark look and the moving design:** web app `circleup-web:motion` and admin portal `circleup-admin:motion`. The services, the
   gateway and the databases did not change. To go back to the version before. Going back was not tried for this version:

   ```sh
   docker stop circleup-web-calls && docker rename circleup-web-calls circleup-web-calls-motion
   docker rename circleup-web-calls-all circleup-web-calls && docker start circleup-web-calls
   docker stop circleup-admin && docker rename circleup-admin circleup-admin-motion
   docker rename circleup-admin-redesign circleup-admin && docker start circleup-admin
   ```

   The phone app from before is `C:\CircleUp-demo-files\circleup-all.apk`, the new one is `circleup-motion.apk`. The backup from just before the update is in
   `C:\CircleUp-demo-files\before-motion-28-dec`. Its files can be read, but it was not restored as a whole.

   Checked after the update: the five addresses of section 2, port 7881, that web and admin reach the gateway and Cognito, that both sign-in pages open, and that the phone app starts.
   **Not checked yet:** signing in, groups and a call with the new versions.

   **Since 28 December, about 20:15, anybody can sign up:** Identity and Notification from `:sign-up` (tagged `:dev`), web app `circleup-web:sign-up`, admin portal `circleup-admin:sign-up`.
   The databases did not change. Emails are on, so every Compose command also needs `-f infra/compose/email.yaml`. To go back. Going back was not tried for this version:

   ```sh
   docker stop circleup-web-calls && docker rename circleup-web-calls circleup-web-calls-sign-up
   docker rename circleup-web-calls-motion circleup-web-calls && docker start circleup-web-calls
   docker stop circleup-admin && docker rename circleup-admin circleup-admin-sign-up
   docker rename circleup-admin-motion circleup-admin && docker start circleup-admin
   ```

   The old web app also works with the new services. To put them back too, tag `circleup/identity-svc:all` and `circleup/notification-svc:all` as `:dev` and recreate the two services.

   The phone app from before is `C:\CircleUp-demo-files\circleup-motion.apk`, the new one is `circleup-sign-up.apk`. The backup from just before the update is in
   `C:\CircleUp-demo-files\before-sign-up-28-dec`. Its databases were restored into an empty server and had the same number of rows.

   Checked after the update: the five addresses of section 2, port 7881, that web and admin reach Cognito, that both sign-in pages open, and 16 healthy services.
   **Not checked yet:** a complete sign-up of a new person, groups and a call with the new versions.

   **Since 28 December, about 20:27, the profile takes only email addresses:** web app `circleup-web:profile`. Nothing else changed. To go back. Going back was not tried for this version:

   ```sh
   docker stop circleup-web-calls && docker rename circleup-web-calls circleup-web-calls-profile
   docker rename circleup-web-calls-sign-up circleup-web-calls && docker start circleup-web-calls
   ```

   The phone app with the same change is `C:\CircleUp-demo-files\circleup-profile.apk`. It was never installed.

   **Since 29 December, about 10:03, blocking, polls, unread counts and photo folders:** Group, Event, Media, Notification and the gateway from `:friends`, web app `circleup-web:friends`.
   The images from before are `:all` for Group, Event, Media and the gateway, and `:sign-up` for Notification. The web app from before is the container `circleup-web-calls-profile`.
   The backup is in `C:\CircleUp-demo-files\before-friends-29-dec`. The phone app is `circleup-friends.apk`, the one from before `circleup-motion.apk`.

   **Since 29 December, about 15:20, every message notifies with names and words, and a ringing call names group and caller:** Identity, Group, Notification, the gateway and Call from
   `:names`, web app `circleup-web:names`. Notification's database went from version 0003 to 0004, which only adds two columns. To go back. Going back was not tried for this version:

   ```sh
   docker stop circleup-web-calls && docker rename circleup-web-calls circleup-web-calls-names
   docker rename circleup-web-calls-friends circleup-web-calls && docker start circleup-web-calls
   ```

   The images of the services from before are `:sign-up` for Identity, `:all` for Call, and `:friends` for Group, Notification and the gateway. Tag them as `:dev` and recreate the five
   services, **Call first**: an older Notification would show the caller's ID in the list of notifications. The database can stay at 0004.

   The backup from just before the update is in `C:\CircleUp-demo-files\before-names-29-dec`. It was restored into an empty server, had the same number of rows, and the
   change of the database was tried there first.

   Checked after the update: 16 healthy services, the same number of groups, members, messages, calls and devices as before, that web and admin reach Cognito, that the sign-in page opens, and
   that Notification gets both names from Group and Identity. **Not checked yet:** signing in, groups, a web call and notifications with the new versions.
   The phone still has `circleup-friends.apk`. It rings with the new servers, but shows no names.

4. **Data.** Only if data is damaged, and never without Pranesh's yes, because everything after the backup would be lost.
