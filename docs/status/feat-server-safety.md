# feat/server-safety

| Task | Status | Notes |
| --- | --- | --- |
| CU-266: an email when the server breaks | Open | The rehearsal on GitHub stops a program and reads the emails. The online server gets it with the next merge into `main`. Open: a real email from there, and the alarm of AWS, which Pranesh creates in the console |
| CU-267: a backup every night | Open | The rehearsal makes backups and restores one into a separate database. Open: the first one on the online server. Bringing back photos was not tested |

Both start through the cron of the server's own user, and `deploy.sh` sets them up at each update. They change nothing in CircleUp's programs. See the
[runbook](../runbooks/backup-and-alarm.md).
