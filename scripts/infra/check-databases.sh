#!/bin/sh
# CU-014 least-privilege checks, run by verify-databases.mjs in a disposable
# client container on the data network. Arguments: groups of
#   <database>:<schema>:<app_role>:<migrator_role>
# Passwords are read from /run/secrets/<role>_password and never printed.
set -eu

HOST=${PGHOST:-postgres}
PROBE="cu014_probe_$(od -An -N4 -tx4 /dev/urandom | tr -d " \n")"
export PGCONNECT_TIMEOUT=5 PGSSLMODE=disable

sql() { # role database statement -> stdout, exit status of psql
  # POSIX sh has no local variables: helpers use _-prefixed names only.
  _r=$1; _d=$2; shift 2
  PGPASSWORD="$(cat "/run/secrets/${_r}_password")" \
    psql -X -q -At -v ON_ERROR_STOP=1 -h "$HOST" -U "$_r" -d "$_d" -c "$*" 2>&1
}

ok() { # description role database statement [expected-output]
  _desc=$1; _expected=${5-}
  if ! _out=$(sql "$2" "$3" "$4"); then
    echo "FAIL: $_desc: $_out"; exit 1
  fi
  if [ -n "$_expected" ] && [ "$_out" != "$_expected" ]; then
    echo "FAIL: $_desc: expected '$_expected', got '$_out'"; exit 1
  fi
}

denied() { # description role database statement error-pattern
  _desc=$1; _pattern=$5
  if _out=$(sql "$2" "$3" "$4"); then
    echo "FAIL: $_desc: unexpectedly allowed"; exit 1
  fi
  case "$_out" in
    *"$_pattern"*) ;;
    *) echo "FAIL: $_desc: expected '$_pattern', got: $_out"; exit 1 ;;
  esac
}

wrong_password() { # role database
  if _out=$(PGPASSWORD=cu014-invalid psql -X -q -At -h "$HOST" -U "$1" -d "$2" -c 'SELECT 1' 2>&1); then
    echo "FAIL: $1: wrong password accepted"; exit 1
  fi
  case "$_out" in *"password authentication failed"*) ;; *) echo "FAIL: $1: $_out"; exit 1 ;; esac
}

for group in "$@"; do
  IFS=: read -r db schema app mig <<EOF
$group
EOF
  # Every database except our own (including maintenance databases).
  others="postgres template1"
  for other in "$@"; do
    other_db=${other%%:*}
    [ "$other_db" = "$db" ] || others="$others $other_db"
  done

  ok "$db: app identity and search_path" "$app" "$db" \
    "SELECT current_user || ',' || current_schema()" "$app,$schema"
  ok "$db: migrator identity and search_path" "$mig" "$db" \
    "SELECT current_user || ',' || current_schema()" "$mig,$schema"

  # Migrator owns DDL in its schema.
  ok "$db: migrator creates table, sequence and function" "$mig" "$db" \
    "CREATE TABLE $schema.$PROBE (id bigserial PRIMARY KEY, v text);
     CREATE FUNCTION $schema.${PROBE}_fn() RETURNS int LANGUAGE sql AS 'SELECT 1';"

  # App gets DML through default privileges, nothing more.
  ok "$db: app DML through default privileges" "$app" "$db" \
    "INSERT INTO $PROBE (v) VALUES ('a'); UPDATE $PROBE SET v = 'b'; SELECT count(*) FROM $PROBE WHERE v = 'b';" "1"
  ok "$db: app executes migrator function" "$app" "$db" "SELECT ${PROBE}_fn()" "1"
  ok "$db: app deletes rows" "$app" "$db" "DELETE FROM $PROBE"
  denied "$db: app cannot create tables" "$app" "$db" "CREATE TABLE cu014_x (id int)" "permission denied for schema"
  denied "$db: app cannot create in public" "$app" "$db" "CREATE TABLE public.cu014_x (id int)" "permission denied for schema public"
  denied "$db: app cannot drop tables" "$app" "$db" "DROP TABLE $PROBE" "must be owner"
  denied "$db: app cannot alter tables" "$app" "$db" "ALTER TABLE $PROBE ADD COLUMN x int" "must be owner"
  denied "$db: app cannot truncate" "$app" "$db" "TRUNCATE $PROBE" "permission denied"
  denied "$db: app cannot create schemas" "$app" "$db" "CREATE SCHEMA cu014_x" "permission denied for database"
  denied "$db: app cannot create temp tables" "$app" "$db" "CREATE TEMP TABLE cu014_x (id int)" "permission denied to create temporary tables"
  denied "$db: migrator cannot create databases" "$mig" "$db" "CREATE DATABASE cu014_x" "permission denied to create database"
  denied "$db: migrator cannot create roles" "$mig" "$db" "CREATE ROLE cu014_x" "permission denied to create role"
  denied "$db: migrator cannot create schemas" "$mig" "$db" "CREATE SCHEMA cu014_x" "permission denied for database"
  denied "$db: migrator cannot read pg_authid" "$mig" "$db" "SELECT count(*) FROM pg_authid" "permission denied"

  # Cross-database isolation for both roles.
  for other_db in $others; do
    denied "$db: app cannot connect to $other_db" "$app" "$other_db" "SELECT 1" "permission denied for database"
    denied "$db: migrator cannot connect to $other_db" "$mig" "$other_db" "SELECT 1" "permission denied for database"
  done
  wrong_password "$app" "$db"
  wrong_password "$mig" "$db"

  ok "$db: migrator removes probe objects" "$mig" "$db" \
    "DROP FUNCTION $schema.${PROBE}_fn(); DROP TABLE $schema.$PROBE;"
  echo "PASS: $db: $mig has schema DDL only; $app has DML only; no access to $(echo "$others" | wc -w) other databases; wrong passwords rejected"
done
