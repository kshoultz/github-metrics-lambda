#!/usr/bin/env bash
set -euo pipefail

ENDPOINT="${AWS_ENDPOINT:-http://localstack:4566}"
REGION="${AWS_DEFAULT_REGION:-us-east-1}"

awsl() { aws --endpoint-url "$ENDPOINT" --region "$REGION" "$@"; }

echo "============================================"
echo "  github-metrics-lambda: deploy-all"
echo "============================================"

# ── 1. Validate env vars ─────────────────────────────────────────────
if [ -z "${GITHUB_TOKEN:-}" ]; then
  echo "ERROR: GITHUB_TOKEN not set in .env"
  exit 1
fi
if [ -z "${GITHUB_ORG:-}" ]; then
  echo "ERROR: GITHUB_ORG not set in .env"
  exit 1
fi

# ── 2. Build env vars JSON ──────────────────────────────────────────
ENV_VARS="{\"Variables\":{\"GITHUB_TOKEN\":\"${GITHUB_TOKEN}\",\"GITHUB_ORG\":\"${GITHUB_ORG}\""
ENV_VARS="${ENV_VARS}}}"

# ── 3. Create IAM role (idempotent) ─────────────────────────────────
echo ""
echo "==> Creating IAM role..."
awsl iam create-role \
  --role-name lambda-role \
  --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' \
  --no-cli-pager 2>/dev/null || true

# ── 4. Build & deploy TypeScript Lambda ─────────────────────────────
echo ""
echo "==> Building TypeScript Lambda..."
mkdir -p /tmp/ts-dist
esbuild src/index.ts \
  --bundle \
  --platform=node \
  --target=node18 \
  --outfile=/tmp/ts-dist/index.mjs \
  --format=esm \
  --banner:js="import { createRequire } from 'module'; const require = createRequire(import.meta.url);"

(cd /tmp/ts-dist && zip -q function.zip index.mjs)

echo "==> Deploying github-metrics (TypeScript)..."
if awsl lambda get-function --function-name github-metrics --no-cli-pager &>/dev/null; then
  awsl lambda update-function-code \
    --function-name github-metrics \
    --zip-file fileb:///tmp/ts-dist/function.zip \
    --no-cli-pager > /dev/null
  awsl lambda update-function-configuration \
    --function-name github-metrics \
    --environment "$ENV_VARS" \
    --no-cli-pager > /dev/null
else
  awsl lambda create-function \
    --function-name github-metrics \
    --runtime nodejs18.x \
    --handler index.handler \
    --zip-file fileb:///tmp/ts-dist/function.zip \
    --role arn:aws:iam::000000000000:role/lambda-role \
    --timeout 30 \
    --memory-size 256 \
    --environment "$ENV_VARS" \
    --no-cli-pager > /dev/null
fi
echo "    ✓ github-metrics deployed"
echo "    Waiting for function to become active..."
awsl lambda wait function-active-v2 --function-name github-metrics

# ── 5. Build & deploy Python Lambda ────────────────────────────────
echo ""
echo "==> Packaging Python Lambda..."
mkdir -p /tmp/py-dist
cp -r python/src /tmp/py-dist/
(cd /tmp/py-dist && zip -qr function.zip src/)

echo "==> Deploying github-metrics-python..."
if awsl lambda get-function --function-name github-metrics-python --no-cli-pager &>/dev/null; then
  awsl lambda update-function-code \
    --function-name github-metrics-python \
    --zip-file fileb:///tmp/py-dist/function.zip \
    --no-cli-pager > /dev/null
  awsl lambda update-function-configuration \
    --function-name github-metrics-python \
    --environment "$ENV_VARS" \
    --no-cli-pager > /dev/null
else
  awsl lambda create-function \
    --function-name github-metrics-python \
    --runtime python3.11 \
    --handler src.handler.handler \
    --zip-file fileb:///tmp/py-dist/function.zip \
    --role arn:aws:iam::000000000000:role/lambda-role \
    --timeout 30 \
    --memory-size 256 \
    --environment "$ENV_VARS" \
    --no-cli-pager > /dev/null
fi
echo "    ✓ github-metrics-python deployed"
echo "    Waiting for function to become active..."
awsl lambda wait function-active-v2 --function-name github-metrics-python

# ── 6. Invoke both Lambdas ──────────────────────────────────────────
echo ""
echo "============================================"
echo "  Invoking TypeScript Lambda..."
echo "============================================"
awsl lambda invoke \
  --function-name github-metrics \
  --no-cli-pager \
  /tmp/ts-response.json > /dev/null
cat /tmp/ts-response.json
echo ""

echo ""
echo "============================================"
echo "  Invoking Python Lambda..."
echo "============================================"
awsl lambda invoke \
  --function-name github-metrics-python \
  --no-cli-pager \
  /tmp/py-response.json > /dev/null
cat /tmp/py-response.json
echo ""

echo ""
echo "============================================"
echo "  ✓ All lambdas deployed and invoked!"
echo "============================================"
