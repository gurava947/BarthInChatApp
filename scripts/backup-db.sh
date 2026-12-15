#!/usr/bin/env bash
# Copies the Postgres database of docker-compose.yml to the S3 bucket, into backups/. Run it from cron every night
# (docs/DEPLOY-AWS.md). The bucket and the keys are read from the .env file next to docker-compose.yml.
# It needs the AWS CLI: sudo snap install aws-cli --classic
set -euo pipefail
cd "$(dirname "$0")/.."
# Reads one name from .env without running the file as a script.
setting() { grep -E "^$1=" .env | head -1 | cut -d= -f2- | tr -d '\r'; }
file="inchat-$(date -u +%Y-%m-%d-%H%M).sql.gz"
docker compose exec -T postgres pg_dump -U "$(setting POSTGRES_USER)" -d "$(setting POSTGRES_DB)" --no-owner --no-privileges | gzip > "/tmp/$file"
endpoint="$(setting S3_ENDPOINT)"
AWS_ACCESS_KEY_ID="$(setting S3_ACCESS_KEY_ID)" AWS_SECRET_ACCESS_KEY="$(setting S3_SECRET_ACCESS_KEY)" AWS_DEFAULT_REGION="$(setting S3_REGION)" \
  aws s3 cp "/tmp/$file" "s3://$(setting S3_BUCKET)/backups/$file" ${endpoint:+--endpoint-url "$endpoint"} --only-show-errors
rm -f "/tmp/$file"
echo "backed up $file"
