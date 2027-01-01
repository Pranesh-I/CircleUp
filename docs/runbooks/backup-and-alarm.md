# The server's alarm and backup

## You got "CircleUp is broken"

1. The email names what is broken. Wait for some minutes: many programs start again by themselves, and then a second email says "CircleUp works again".
2. If not: AWS Console, EC2, select the server, *Connect, Session Manager*, then `sudo -iu circleup`.
3. `docker ps -a --format '{{.Names}} {{.Status}}'` shows all programs. `docker logs --tail 50 NAME` shows why one stopped.
4. `circleup-deploy "$(cat running)"` starts everything again with the same version, and keeps the data.

**"The disk is … % full":** `docker system df` and `du -sh backups nightly` show what needs the room.
**"There is no backup":** `tail nightly.log`, then `bash app/infra/online/nightly.sh now`.

The checks run every two minutes, and two bad ones in a row send the email. After a start of the server they wait for 10 minutes. AWS tells when the server itself fails, if
the stack of `infra/online/alarm.yaml` was created.

## Backups

`/opt/circleup/nightly/` holds the newest seven: all databases, and the photos in the newest two. `checksums` proves that no file changed. Every hour the server looks whether the
newest one is older than 20 hours, and then makes the next one. So it also works when the server is off at night.

**They are on the same server.** If the server or its disk is deleted, they are gone too. A copy elsewhere is not built.

## Look into a backup without touching the real data

```bash
sudo -iu circleup
cd nightly && ls && cd THE-FOLDER && sha256sum -c checksums
sql() { docker exec -i circleup-postgres-1 sh -c 'export PGPASSWORD="$(cat "$POSTGRES_PASSWORD_FILE")"; program=$1; shift; exec "$program" -U "$POSTGRES_USER" "$@"' x "$@"; }
sql createdb restore_check
sql pg_restore -d restore_check --no-owner --no-privileges < group_db.dump
sql psql -d restore_check -c '\dt *.*'
sql dropdb restore_check
```

Putting a backup back over the real data deletes everything since then, and deletions of accounts would have to be repeated. That is a decision for Pranesh, and not a command to copy
from here.

**Tested:** the rehearsal on GitHub restores one database into a separate one and compares a table. **Not tested:** bringing back the photos, or everything on a new server.
