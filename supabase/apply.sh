#!/usr/bin/env bash
# Apply the TK Adventure Co. Supabase schema and (optionally) the test users.
#
#   export SUPABASE_DB_PASSWORD='your database password'   # never commit this
#   ./supabase/apply.sh <project-ref> [pooler-host]
#
# Connects through the Supabase *session pooler* (port 5432, IPv4 friendly) with
# user postgres.<project-ref>. Supabase says the pooler host cannot be built from the
# region alone, so the best input is the host from Dashboard > Connect > Session pooler
# (looks like aws-1-us-east-2.pooler.supabase.com). Pass it as the 2nd argument or in
# SUPABASE_POOLER_HOST. If you give neither, this script tries the known pooler hosts
# until one answers for your project.
#
# Options (environment variables):
#   SKIP_SEED=1              apply schema.sql only (skip the test users)
#   SEED_TEST_PASSWORD=...   required to seed test users; never commit this
set -euo pipefail

REF="${1:-}"
HOST="${2:-${SUPABASE_POOLER_HOST:-}}"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ -z "$REF" ]]; then
  echo "usage: SUPABASE_DB_PASSWORD=... $0 <project-ref> [pooler-host]" >&2
  exit 2
fi
if [[ -z "${SUPABASE_DB_PASSWORD:-}" ]]; then
  echo "Set SUPABASE_DB_PASSWORD first (export SUPABASE_DB_PASSWORD='...')." >&2
  exit 2
fi
command -v psql >/dev/null 2>&1 || { echo "psql is not installed (try: sudo apt-get install postgresql-client)." >&2; exit 2; }

export PGPASSWORD="$SUPABASE_DB_PASSWORD"
export PGSSLMODE=require
export PGCONNECT_TIMEOUT=8
USER_NAME="postgres.${REF}"

try_host() {
  psql -h "$1" -p 5432 -U "$USER_NAME" -d postgres -Atqc 'select 1' >/dev/null 2>&1
}

if [[ -z "$HOST" ]]; then
  echo "No pooler host given; probing Supabase session pooler hosts for project $REF ..."
  regions=(us-east-1 us-east-2 us-west-1 us-west-2 ca-central-1 sa-east-1 eu-west-1 eu-west-2 eu-west-3 eu-central-1 eu-central-2 eu-north-1 ap-south-1 ap-southeast-1 ap-southeast-2 ap-northeast-1 ap-northeast-2)
  for n in 1 0; do
    for r in "${regions[@]}"; do
      cand="aws-${n}-${r}.pooler.supabase.com"
      if try_host "$cand"; then HOST="$cand"; break 2; fi
    done
  done
  if [[ -z "$HOST" ]]; then
    echo "Could not find a pooler host that accepts this project ref and password." >&2
    echo "Copy the host from Dashboard > Connect > Session pooler and pass it as the 2nd argument." >&2
    echo "Also double-check SUPABASE_DB_PASSWORD (reset it under Database settings if unsure)." >&2
    exit 1
  fi
  echo "Found pooler host: $HOST"
fi

run_file() {
  echo "==> applying $1"
  psql -h "$HOST" -p 5432 -U "$USER_NAME" -d postgres -v ON_ERROR_STOP=1 -q -f "$DIR/$1"
}

run_file schema.sql
if [[ "${SKIP_SEED:-0}" != "1" ]]; then
  if [[ -z "${SEED_TEST_PASSWORD:-}" ]]; then
    echo "Skipping test users: set SEED_TEST_PASSWORD to seed them. The password is not stored in the repo."
  else
    echo "==> applying seed_test_users.sql"
    python3 - "$DIR/seed_test_users.sql" <<'PY' | psql -h "$HOST" -p 5432 -U "$USER_NAME" -d postgres -v ON_ERROR_STOP=1 -q
import os, sys
pw = os.environ["SEED_TEST_PASSWORD"]
tag = "seedpw"
while tag in pw:
    tag += "x"
sys.stdout.write("select set_config('tk.seed_password', $%s$%s$%s$, false);\n" % (tag, pw, tag))
with open(sys.argv[1], encoding="utf-8") as fh:
    sys.stdout.write(fh.read())
PY
    echo "Done. Test users were seeded from SEED_TEST_PASSWORD: kimugh, krysoverland, brianguitar, tylerjeep, darinb, keilab"
  fi
else
  echo "Done. Schema applied; test users skipped."
fi
