#!/bin/sh
# Source this helper, then call read_password with a mounted secret path.
# Check bytes before command substitution, which otherwise strips trailing LF.
read_password() {
    if [ "$(wc -c < "$1")" -ne 64 ] || ! LC_ALL=C grep -Eq '^[0-9a-f]{64}$' "$1"; then
        echo 'Invalid password file: expected 64 lowercase hex bytes without CR/LF/BOM.' >&2
        exit 1
    fi
    password=$(cat "$1")
}
