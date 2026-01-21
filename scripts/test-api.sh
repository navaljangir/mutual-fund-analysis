#!/bin/bash

# API Test Script for Mutual Fund Analytics
# Usage: ./scripts/test-api.sh

BASE_URL="http://localhost:3000/api/v1"

echo "=== FUNDS (Cursor-based Pagination) ==="

echo -e "\n1. List all funds (first page)"
curl -s "$BASE_URL/funds?limit=5" | jq

echo -e "\n2. List funds - next page using cursor"
echo "   (Use 'cursors.next' from previous response)"
# Example: curl -s "$BASE_URL/funds?limit=5&cursor=3" | jq

echo -e "\n3. Get fund details with latest NAV"
curl -s "$BASE_URL/funds/118989" | jq

echo -e "\n4. Filter by AMC (HDFC)"
curl -s "$BASE_URL/funds?amc=HDFC" | jq

echo -e "\n5. Filter by category (EQUITY)"
curl -s "$BASE_URL/funds?category=EQUITY" | jq


echo -e "\n=== ANALYTICS ==="

echo -e "\n6. Get 1Y analytics"
curl -s "$BASE_URL/funds/118989/analytics?window=1Y" | jq

echo -e "\n7. Get 3Y analytics"
curl -s "$BASE_URL/funds/118989/analytics?window=3Y" | jq

echo -e "\n8. Get 5Y analytics"
curl -s "$BASE_URL/funds/118989/analytics?window=5Y" | jq


echo -e "\n=== RANKINGS (Cursor-based Pagination) ==="

echo -e "\n8. Ranked funds by CAGR (3Y) - First page"
curl -s "$BASE_URL/funds/rank?window=3Y&limit=5" | jq

echo -e "\n9. Ranked funds - Using cursor for next page"
echo "   (Use 'cursors.next' from previous response)"
# Example: curl -s "$BASE_URL/funds/rank?window=3Y&limit=5&cursor=25.5_123" | jq

echo -e "\n10. Top 5 performers"
curl -s "$BASE_URL/funds/top-performers?window=3Y&limit=5" | jq

echo -e "\n11. Lowest drawdown funds"
curl -s "$BASE_URL/funds/lowest-drawdown?window=3Y&limit=5" | jq

echo -e "\n12. Single fund's rank"
curl -s "$BASE_URL/funds/118989/rank?window=3Y" | jq

echo -e "\n13. Compare funds"
curl -s -X POST "$BASE_URL/funds/compare" \
  -H "Content-Type: application/json" \
  -d '{"schemeCodes": ["118989", "120164", "125354"], "window": "3Y"}' | jq


echo -e "\n=== SYNC ==="

echo -e "\n14. Get sync status"
curl -s "$BASE_URL/sync/status" | jq

echo -e "\n15. Get rate limit status"
curl -s "$BASE_URL/sync/rate-limit" | jq

# Uncomment to trigger sync (takes time due to rate limiting)
# echo -e "\n16. Trigger sync"
# curl -s -X POST "$BASE_URL/sync/trigger" \
#   -H "Content-Type: application/json" \
#   -d '{"force": true}' | jq


echo -e "\n=== HEALTH ==="

echo -e "\n17. Health check"
curl -s "$BASE_URL/health" | jq

echo -e "\n=== DONE ==="
