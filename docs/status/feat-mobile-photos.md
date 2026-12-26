# Status: feat/mobile-photos (CU-127, CU-128)

Photos in the [phone app](../../apps/mobile/README.md), built on laptop 2 from `feat/mobile-groups` at ae24dbf. Status values: OPEN, DONE, BLOCKED.

**NOT RUN on a phone.** Laptop 2 has no phone and no running services. Types, lint, unit tests and the JavaScript bundle passed. No screen has been
seen yet, so both tasks stay OPEN until they were tried on the phone.

| Task | Status | What | Evidence (in `apps/mobile/tests`) |
| --- | --- | --- | --- |
| CU-127 | OPEN: NOT RUN on a phone | M11: choose or take several photos, upload each with progress, error and "Try again" | `photos-upload`, `photos-queue` |
| CU-128 | OPEN: NOT RUN on a phone | M12: album, one photo, download, delete, space used | `photos-album` |

The tests cover the logic. Screens, the system picker, the camera and saving to the phone have no automated test.

## For laptop 1

These files belong to laptop 1. Without changes 1 to 3 the pages only say that photos are not set up. Without 4 nobody can reach them.

1. **`app.config.ts`**, in `extra`, after `livekitOrigin`:

   ```ts
   storageOrigin: env("CIRCLEUP_STORAGE_ORIGIN", "http://localhost:9480"),
   ```

2. **`src/config.ts`**: add `storageOrigin: string` to `Config`.

3. **`src/app/_layout.tsx`**, inside `<Stack.Protected guard={isIn}>`. A page that is not named there stays open after signing out.

   ```tsx
   <Stack.Screen name="groups/[groupId]/photos/index" options={{ title: "Photos" }} />
   <Stack.Screen name="groups/[groupId]/photos/add" options={{ title: "Add photos" }} />
   <Stack.Screen name="groups/[groupId]/photos/[photoId]" options={{ title: "Photo" }} />
   ```

4. **`src/app/groups/[groupId]/index.tsx`**, beside the other rows:

   ```tsx
   {data && <Row title="Photos" extra="See, add and download pictures" onPress={() => router.push({ pathname: "/groups/[groupId]/photos", params: { groupId } })} />}
   ```

5. **On the laptop with the phone:** `adb reverse tcp:9480 tcp:9480`, with object storage running. The origin must be exactly the one that Media signs its
   links for: `localhost` and `127.0.0.1` are different origins.

## How it works

- **Checks before uploading** are those of the web app: JPEG, PNG or WebP by content and not by name, the group's size limit (at most 10 MB), and SHA-256.
- **Photos go straight to storage** with the signed headers only, never our access token. Any other origin than the configured one is refused, for
  uploads, pictures and downloads. Our code never logs or shows an address, and replaces errors that could contain one.
- **One photo is sent at a time.** A lost connection, or photos being switched off, stops the rest, and each can be tried again.
- **No permission to read photos is asked for.** The system picker needs none. The camera asks for the camera.
- **Saving:** Android 11 and later let an app add pictures without a permission. Android 10 and older would need one that `app.config.ts` blocks,
  so there the person chooses a folder.
- **Nothing is kept:** pictures from storage stay in memory. Copies made by the picker and for a download are in the cache and are deleted after use.
- **Deleting** is offered to the person who added the photo and to the group's owner, and asks first. Media checks that again. A photo that is already
  gone counts as deleted. The same for the web is on `feat/web-photo-delete`.
- **A new preview** is looked for every 2 seconds, at most 15 times.

## To try on the phone

1. Choose several photos at once, among them one above 10 MB and one of a wrong type.
2. Take a photo. Refuse the camera once, and use the button to the settings.
3. Download a photo. It must appear in the phone's gallery **without a question about permissions**.
4. Switch the network off during an upload, then "Try again": the photo must be there only once.
5. A full group, a group with photos switched off, an ended group, and a member who is removed while the album is open.
6. While pictures load, and after stopping storage so that they fail: `adb logcat | grep -c X-Amz-Signature` must print 0. The library for pictures writes its own
   errors to the phone's log. We expect no address in them, but could not confirm it without a phone.
7. Delete your own photo, and somebody else's as the owner. The album and the space used must be up to date after going back. A member who is
   neither must not see the button.
8. Large text (200%), dark colours, TalkBack.

## Known limits

- Leaving "Add photos" stops the uploads that are not finished.
- HEIC pictures are refused, as on the web. So is a camera picture above the limit: the app does not make it smaller.
- The code has a branch for iOS, which was not tried.
