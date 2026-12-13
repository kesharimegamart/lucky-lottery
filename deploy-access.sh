#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
npm install
# Update only callable endpoints that check sessions. Do not redeploy scheduled or event jobs.
targets=firestore:rules
for name in agentClientAccess agentWallet configureFunRound dailyFunRoundTarget enterFunRound enterFunRoundCart getFunRoundActivity getMyFunRoundEntries manualCricket recordWalletLogin roundCategoryLocks saveFunRoundSchedule walletCommissionPreference; do
  targets+=",functions:$name"
done
npx --yes firebase-tools deploy --project lucky-lottery-1d174 --only "$targets"
