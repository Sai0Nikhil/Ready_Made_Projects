#!/usr/bin/env bash
# One-time migration for mongodb_data volumes created BEFORE authentication
# was enabled in docker-compose.yml.
#
# The hardened stack starts mongod with --auth + replica set, but an old
# volume contains no users, so the healthcheck and backend can never
# authenticate. MongoDB's localhost exception allows bootstrapping from
# inside the container while zero users exist.
#
# Usage:
#   1. Set MONGO_ROOT_USER / MONGO_ROOT_PASSWORD in the root .env.
#   2. docker compose up -d mongodb      # healthcheck will flap; expected
#   3. scripts/mongo-auth-migrate.sh
#   4. docker compose up -d              # full stack should come up healthy
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -f .env ]; then set -a; . ./.env; set +a; fi
: "${MONGO_ROOT_USER:=admin}"
: "${MONGO_ROOT_PASSWORD:?MONGO_ROOT_PASSWORD must be set (see root .env.example)}"

echo ">> Initiating replica set rs0 (idempotent)..."
docker exec rmp-mongodb mongosh --quiet --eval '
  try { rs.status(); print("   already initiated"); }
  catch (e) {
    rs.initiate({_id: "rs0", members: [{_id: 0, host: "mongodb:27017"}]});
    print("   initiated");
  }'

echo ">> Waiting for primary election..."
for _ in $(seq 1 15); do
  state="$(docker exec rmp-mongodb mongosh --quiet --eval \
    'try { print(db.hello().isWritablePrimary) } catch (e) { print("false") }' 2>/dev/null || echo false)"
  [ "$state" = "true" ] && break
  sleep 2
done

echo ">> Creating root user '$MONGO_ROOT_USER' via localhost exception..."
docker exec -e MU="$MONGO_ROOT_USER" -e MP="$MONGO_ROOT_PASSWORD" rmp-mongodb \
  mongosh --quiet --eval '
    try {
      db.getSiblingDB("admin").createUser({
        user: process.env.MU, pwd: process.env.MP,
        roles: [{role: "root", db: "admin"}]
      });
      print("   user created");
    } catch (e) {
      if (e.codeName === "DuplicateKey" || /already exists/.test(e.message)) {
        print("   user already exists, nothing to do");
      } else { throw e; }
    }'

echo ">> Migration complete. Now run: docker compose up -d"
