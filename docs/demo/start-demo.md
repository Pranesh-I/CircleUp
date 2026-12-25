# Start the demo after a restart of the laptop

For Pranesh and Claude. **Not tested yet from a full restart** (26 December). Do it once before 28 December and write the date and the result here.

Everything runs on the laptop. The phone reaches it through the **USB cable**, so the address of the laptop and the Wi-Fi of the room do not matter.

## 1. Start (about 5 minutes)

1. Connect the laptop to the internet. If the room's Wi-Fi is uncertain, use a phone's hotspot.
2. Start **Docker Desktop** and wait until it says that it is running. All services and databases start by themselves.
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

`000` means that nothing answers there. Then try it for real: sign in on both, open a group, one short call.

## 3. If something is wrong

| What you see | What to do |
| --- | --- |
| One service is `unhealthy` for more than 10 minutes | `docker restart <name>` |
| The phone loads nothing | The cable. Step 4 again |
| The phone's map stays empty | The phone has no internet. Everything else goes on working |
| A locked phone does not ring | The laptop or the phone has no internet |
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

**Without the Wi-Fi of the room:** the phone uses its mobile data and shares it as a hotspot, and the laptop joins that hotspot. The cable stays plugged in.
**To be tested with the installed release build before 28 December**, with a call of 3 minutes and another Wi-Fi than at home.

## 5. The fallback

**Not made yet.** It follows after the morning demo of 26 December: the tag `demo-fallback-26-dec`, the app's file with its checksum, the images `:demo-fallback`, and a
tested backup. The exact steps for going back are written here then.
