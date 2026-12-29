# feat/email-provider: emails for invitations and codes

26 December 2026.

| Task | What | State |
| --- | --- | --- |
| CU-198 | Notification sends email over SMTP, for group and organization invitations and for the codes of added addresses | Built and tested against a stand-in. **BLOCKED** for real emails: there is no mail account yet, and the antivirus stands in the way (below) |
| CU-199 | Text messages (SMS) | **BLOCKED**: every provider costs money. The interface is ready, nothing is built |

**To turn it on:** `infra/compose/email.yaml`, a new opt-in file like `push.yaml`. Its first lines say what is needed: a mail server, an account and its
password in a secret file. `compose.yaml` is not changed. Settings that are only half there stop the service at the start.

**Safety:** the connection is always encrypted, and the certificate is always checked. The password, addresses and texts are never logged. An address that
could add a second recipient is refused. After a crash the same message keeps its Message-ID.

**Found on the demo laptop:** a container there cannot trust `smtp.gmail.com` on 465 or 587, because AVG replaces the certificate of mail servers. Nothing was
sent or signed in for this test. Such messages end as `CERTIFICATE_NOT_TRUSTED` and are tried again. AVG has to leave these connections alone first
(its mail protection scans encrypted connections). The check is not switched off for it.

**Tests:** `test_smtp.py`, 19 passed. Lint and types passed. The other tests of the service did not run on the laptop, because AVG also blocks a
download that they need. CI runs them.

**Not covered:** a real mail server, delivery to an inbox, and spam filters.
