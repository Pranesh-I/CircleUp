# Status: feat/media (Wave 2, Track C)

Tasks CU-075 to CU-084. Status values: OPEN, DONE, BLOCKED. DONE means every criterion was met and its tests
ran and passed. On 24 December 2026, on real PostgreSQL and the storage emulator and on top of `release/v1.0.0` at `dc02c27`:
all 245 tests of `services/media-svc` passed. After one more change to `CompleteUpload`, the tests that complete uploads
passed again, with a new one. The full suite passed locally at `d7d1ee6`; CI runs it for every push to the pull request.

| Task | Status | Evidence (in `services/media-svc/tests`) |
| --- | --- | --- |
| CU-075 | DONE | `test_models.py`; the shared test in `packages/circleup-db` upgrades, downgrades and compares migration `0003` with the models |
| CU-076 | DONE | `test_quota.py`: 20 simultaneous reservations, exactly as many as fit |
| CU-077 | DONE | `test_config.py`, `test_storage.py`, `test_bucket_rules.py`. The real bucket is **not created**, and its rules are not tested on AWS |
| CU-078 | DONE | `test_storage.py`, `test_album.py`, `test_uploads.py`; with the real Group in `test_with_group.py` |
| CU-079 | DONE | `test_images.py`, `test_cleaner.py`, `test_uploads.py`, `test_album.py` |
| CU-080 | DONE | `test_uploads.py`, `test_album.py`, `test_with_group.py` |
| CU-081 | DONE | `test_work.py` |
| CU-082 | DONE | `test_work.py` |
| CU-083 | DONE | `test_uploads.py`, `test_quota.py`, `test_images.py`, `test_storage.py` |
| CU-084 | DONE | `test_work.py`, `test_album.py` |

## How it works

1. `CreateUpload` reserves the bytes under a lock on the group's album row and signs a link for `incoming/<id>`.
2. `CompleteUpload` reads the stored bytes, checks size, checksum and type, and decodes the whole image in a separate
   process. It stores the checked bytes as `photos/<id>`, asks Group again, and publishes under the same lock.
3. Timed jobs make the thumbnail, end expired reservations and delete objects. An upload's objects are deleted
   when it ends, and once more an hour after its reservation, because its link may still have been used.

4. At most two originals are in memory at a time. `CompleteUpload` answers `UNAVAILABLE` after 2 seconds without room, and
   **the app must then try again**; a thumbnail job without room is retried by the job runner. A repeated `CompleteUpload`
   for the same photo waits for the first one, up to 20 seconds, and takes no room of its own.

5. Media removes the metadata before it stores the original (`cleaner.py`, in the decoder's process). The photo's size and the
   quota are those of the stored file. The announced checksum belongs to the raw upload; storage checks the stored file's own.

## Decisions

- **24 December 2026, photo metadata:** removed from originals, because a group member could otherwise see where a photo was
  taken. Decided by the coordination chat, delegated by Pranesh. Location, camera, owner, comments, XMP, IPTC, embedded
  thumbnails and everything after the picture (second pictures, films) are gone; orientation and colour profile stay. The
  picture is not compressed again. A broken or unknown structure is refused as `UNSUPPORTED_IMAGE_TYPE`, and so are
  **animated** PNG and WebP, of which only the first picture would have been checked.
  Also gone, with the second picture: the HDR gain map of phone JPEGs. A JPEG with loose bytes between its parts is refused.
- **How long the raw upload exists:** Media deletes it when the upload completes or ends, normally within seconds. An upload
  that is never completed ends after 20 minutes. A last deletion runs 80 minutes after the reservation, for a link that was
  used again. While storage or Media is down, deletion waits and is retried. Members never get a link to read it.
- **24 December 2026, image size limits:** the limits below stay for now. More memory for Media is a possible later change to
  Compose and needs its own approval.

## Choices to confirm

- **Large images.** Decoding is limited to 100 MB of memory, because the container has 256 MB. Measured with
  Pillow 13, that allows about 64 megapixels for ordinary JPEG, 14 for progressive JPEG, 22 for opaque PNG,
  11 for transparent PNG and **6 for WebP**. Larger ones are refused as `UNSUPPORTED_IMAGE_TYPE`.
- **Reservation:** 5 minutes longer than the upload link. **Caption:** at most 500 characters. **Thumbnail:** JPEG,
  at most 512 pixels a side. **Reason** for deleting a reported photo: as in Group, 1 to 500 printable characters.

## Open points

- **Dependency check: one approved exception.** Pillow 13.0.0 has GHSA-rr9w-vmjp-9cg9 (CVE-2026-137940). It is the newest
  release and every release is affected. The fault is in `ImageMath`, which Media never uses; Media opens only JPEG, PNG and
  WebP, in a process of its own. `test_images.py` fails if that changes. Pranesh approved ignoring only this CVE, in
  `pip-audit` only and for Media's lock file only (`scripts/ci/check.mjs`). **Remove the exception when Pillow releases a fix.**
- **Compose (frozen):** more memory for `media-svc`, for example `mem_limit: 512m`, would allow WebP photos of
  12 megapixels, after `MAXIMUM_DECODED_BYTES` in `decoder.py` is raised too. Not changed.
- **Account deletion** has no tracker task. Media does not yet handle `AccountDeleted`.
- **AWS:** apply and check the rules in [infra/s3](../../infra/s3/README.md) after approval.
- **Speed:** the target of 5 seconds from upload to download (p95) has not been measured. Each image starts a
  decoder process.
- **Browser:** the web app's Content-Security-Policy must allow the storage address before the first photo screen.
