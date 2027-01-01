# CircleUp on the internet

One server in Mumbai runs the same images as the laptop. The laptop's demo does not depend on it and stays the fallback.

| Address | Leads to |
| --- | --- |
| `NAME.duckdns.org` | Web app |
| `api.NAME…` | The gateway, only `/v1/…`, without webhooks and with limits |
| `photos.NAME…` | Signed photo links only |
| `calls.NAME…` | Signalling of calls. Sound and video use ports 7881, 3478 and 50000 to 50099 |
| `admin.NAME…` | Admin portal, only from `CIRCLEUP_ADMIN_ADDRESS` |

`Caddyfile` is the only way in on ports 80 and 443. `api-edge.cfg` holds the limits: for one internet address 50 requests in 10 seconds without
sign-in, and 500 in all.

## Create the server

Costs money or credits. Only after Pranesh's yes.

1. Optional, in AWS Systems Manager, Parameter Store, as `SecureString`: `/circleup/firebase-key` (the whole key file), `/circleup/smtp-username` and
   `/circleup/smtp-password`. Without them CircleUp runs, but sends no push messages or no emails.
2. CloudFormation in Mumbai, *Create stack*, upload `server.yaml`, name `circleup`. The server installs itself and starts the newest version.
3. In DuckDNS, enter the output `ServerAddress` as the address of the name.
4. In GitHub, *Settings, Secrets and variables, Actions, Variables*: `AWS_DEPLOY_ROLE`, `AWS_INSTANCE` and `AWS_DOCUMENT` from the outputs. None is secret. From then on
   every merge into `main` updates the server, while it is on.

## What happens at an update

`deploy.sh` fetches the images of the commit, makes a backup, migrates the databases, starts everything and asks for the pages. If that fails, the version from before
comes back. Calls that are going on are cut. New passwords and certificates were made on the server itself, and the database started empty.

Your own address changed and the admin portal does not open? Put the new one into the parameter `/circleup/admin-address` and run the last update again.

**Look inside:** EC2, select the server, *Connect, Session Manager*. The first start is in `/var/log/circleup-first.log`.

**Stop and delete:** a stopped server still costs its disk and address. Deleting the stack deletes everything, also the data and the backups on it.
Never *update* the stack without looking at the change set first: a newer Ubuntu image replaces the server and its data.

**Alarm and backup:** the server looks at itself every two minutes and sends an email when something breaks, from and to the account of
`/circleup/smtp-username`. Once a day it makes a backup. Each update sets both up again. See the [runbook](../../docs/runbooks/backup-and-alarm.md).

**When the server itself dies,** only AWS can tell. For that, once: CloudFormation in Mumbai, *Create stack*, upload `alarm.yaml`, name `circleup-alarm`, enter
the output `AwsInstance` of the stack `circleup` and your email address, and then press the link in the email from AWS. It does not change the server. Stopping
the server on purpose sends nothing.

**Known limits:** the website's own pages have no limit for one address. Relayed calls over port 443 do not work, because Caddy uses that port. The backups are on the
same server.
