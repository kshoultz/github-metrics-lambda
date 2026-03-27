#!/usr/bin/env bash
set -euo pipefail

# Deploy the GitHub Metrics Lambda to LocalStack.
#
# Prerequisites:
#   1. docker compose up -d
#   2. Copy .env.example to .env and set GITHUB_TOKEN and GITHUB_ORG
#   3. AWS CLI installed (https://aws.amazon.com/cli/)
#
# Usage:
#   ./scripts/deploy-local.sh

FUNCTION_NAME="github-metrics"
REGION="us-east-1"
ENDPOINT="http://localhost:4566"

# Wrapper: use aws CLI with --endpoint-url
awsl() { aws --endpoint-url "$ENDPOINT" "$@"; }

echo "==> Building Lambda bundle..."
npx esbuild src/index.ts \
  --bundle \
  --platform=node \
  --target=node18 \
  --outfile=dist/index.mjs \
  --format=esm \
  --banner:js="import { createRequire } from 'module'; const require = createRequire(import.meta.url);"

# Package as zip
echo "==> Packaging..."
cd dist
zip -q function.zip index.mjs
cd ..

# Load .env file
if [ -f .env ]; then
  # shellcheck disable=SC1091
  source .env
fi

if [ -z "${GITHUB_TOKEN:-}" ]; then
  echo "ERROR: GITHUB_TOKEN not set. Copy .env.example to .env and add your token."
  exit 1
fi
if [ -z "${GITHUB_ORG:-}" ]; then
  echo "ERROR: GITHUB_ORG not set. Copy .env.example to .env and add your org name."
  exit 1
fi

ENV_VARS="{\"Variables\":{\"GITHUB_TOKEN\":\"${GITHUB_TOKEN}\",\"GITHUB_ORG\":\"${GITHUB_ORG}\"}}"

# Check if function exists
if awsl lambda get-function --function-name "$FUNCTION_NAME" --region "$REGION" &>/dev/null; then
  echo "==> Updating existing function..."
  awsl lambda update-function-code \
    --function-name "$FUNCTION_NAME" \
    --zip-file fileb://dist/function.zip \
    --region "$REGION" \
    --no-cli-pager

  awsl lambda update-function-configuration \
    --function-name "$FUNCTION_NAME" \
    --environment "$ENV_VARS" \
    --region "$REGION" \
    --no-cli-pager
else
  echo "==> Creating function..."
  # Create execution role first
  awsl iam create-role \
    --role-name lambda-role \
    --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' \
    --region "$REGION" \
    --no-cli-pager 2>/dev/null || true

  awsl lambda create-function \
    --function-name "$FUNCTION_NAME" \
    --runtime nodejs18.x \
    --handler index.handler \
    --zip-file fileb://dist/function.zip \
    --role arn:aws:iam::000000000000:role/lambda-role \
    --timeout 30 \
    --memory-size 256 \
    --environment "$ENV_VARS" \
    --region "$REGION" \
    --no-cli-pager
fi

echo ""
echo "==> Deployed! Invoke with:"
echo ""
echo "  aws --endpoint-url $ENDPOINT lambda invoke --function-name $FUNCTION_NAME --region $REGION /dev/stdout"
echo ""
