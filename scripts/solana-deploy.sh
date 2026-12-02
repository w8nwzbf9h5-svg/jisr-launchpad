#!/usr/bin/env bash
# Deploys the Landing Pad program to a Solana network, starts it, and makes it final.
# Used by .github/workflows/solana-mainnet.yml for the real network, and rehearsed against a local
# node on every change by .github/workflows/solana.yml, so these exact commands are tested.
#
# Needs in the environment:
#   RPC_URL          the network
#   DEPLOYER_KEY     key file that pays for the deployment
#   PROGRAM_KEY      key file of the program's address (the program must have been built for it)
#   PROGRAM_SO       the built program
#   STABLE_MINT      the stablecoin every coin is priced and reserved in
#   PLATFORM_WALLET  receives the launchpad's 2% fee
#   ADMIN_WALLET     becomes the admin once it accepts on the Solana page
# Optional:
#   HOOK_KEY, HOOK_SO  the transfer-check program (jisr_hook) the program was built against. Deployed first and
#                      made final together with the program; taken down with it if the program is taken down.
#   PRIORITY         extra fee, in micro-lamports per compute unit, to get through a busy network
#
# Order matters:
#   1. deploy, still changeable;
#   2. start the program and read its settings back (scripts/solana-start.js);
#   3. only if the settings are ours: remove the upgrade authority, so nobody can ever change the program.
# The program's one-time setup can be sent by anyone. If somebody else sends it first, step 2 fails,
# the program is taken down, its SOL comes back to the deployer, and nothing was made final.
set -euo pipefail
: "${RPC_URL:?}" "${DEPLOYER_KEY:?}" "${PROGRAM_KEY:?}" "${PROGRAM_SO:?}" "${STABLE_MINT:?}" "${PLATFORM_WALLET:?}" "${ADMIN_WALLET:?}"
here="$(cd "$(dirname "$0")" && pwd)"
PROGRAM_ID="$(solana address -k "$PROGRAM_KEY")"
DEPLOYER="$(solana address -k "$DEPLOYER_KEY")"
echo "Deploying $PROGRAM_ID from $DEPLOYER"

fee=()
if [ -n "${PRIORITY:-}" ] && [ "${PRIORITY}" != "0" ]; then fee=(--with-compute-unit-price "$PRIORITY"); fi

HOOK_ID=""
close_hook() { if [ -n "$HOOK_ID" ]; then solana program close "$HOOK_ID" -k "$DEPLOYER_KEY" -u "$RPC_URL" --bypass-warning || echo "Closing the transfer-check program failed; close it by hand to recover its SOL."; fi; }
if [ -n "${HOOK_KEY:-}" ]; then
  : "${HOOK_SO:?}"
  HOOK_ID="$(solana address -k "$HOOK_KEY")"
  echo "--- 0. deploy the transfer-check program $HOOK_ID (still changeable)"
  hook_buffer="$(mktemp -u /tmp/jisr-hook-buffer-XXXXXX.json)"
  solana-keygen new --no-bip39-passphrase --silent --force -o "$hook_buffer"
  if ! solana program deploy "$HOOK_SO" --program-id "$HOOK_KEY" --buffer "$hook_buffer" -k "$DEPLOYER_KEY" -u "$RPC_URL" --max-sign-attempts 60 "${fee[@]}"; then
    rm -f "$hook_buffer"
    solana program close --buffers -k "$DEPLOYER_KEY" -u "$RPC_URL" || true
    exit 1
  fi
  rm -f "$hook_buffer"
fi

echo "--- 1. deploy (still changeable)"
# The upload goes through a temporary account. Naming its key file here keeps the tool from printing
# a recovery phrase for it into the log. That account's money is controlled by the deployer key either way.
buffer_key="$(mktemp -u /tmp/jisr-buffer-XXXXXX.json)"
solana-keygen new --no-bip39-passphrase --silent --force -o "$buffer_key"
trap 'rm -f "$buffer_key"' EXIT
if ! solana program deploy "$PROGRAM_SO" --program-id "$PROGRAM_KEY" --buffer "$buffer_key" -k "$DEPLOYER_KEY" -u "$RPC_URL" --max-sign-attempts 60 "${fee[@]}"; then
  echo "The upload did not finish. Returning what was paid for it to $DEPLOYER."
  solana program close --buffers -k "$DEPLOYER_KEY" -u "$RPC_URL" || echo "Closing the upload account failed. Its SOL is still controlled by $DEPLOYER: run 'solana program close --buffers' with that key."
  close_hook
  exit 1
fi

# Used only by the rehearsal (solana/client-test/rehearsal.js) to play a stranger who starts the program
# before we do. The real deployment never sets it.
if [ -n "${REHEARSAL_AFTER_DEPLOY:-}" ]; then
  echo "--- rehearsal only: $REHEARSAL_AFTER_DEPLOY"
  RPC_URL="$RPC_URL" PROGRAM_ID="$PROGRAM_ID" bash -c "$REHEARSAL_AFTER_DEPLOY"
fi

echo "--- 2. start the program and check its settings"
if ! RPC_URL="$RPC_URL" PROGRAM_ID="$PROGRAM_ID" PRIORITY="${PRIORITY:-0}" node "$here/solana-start.js" "$DEPLOYER_KEY" "$STABLE_MINT" "$PLATFORM_WALLET" "$ADMIN_WALLET"; then
  echo "The program could not be started with our settings. Taking it down; its SOL returns to $DEPLOYER."
  solana program close "$PROGRAM_ID" -k "$DEPLOYER_KEY" -u "$RPC_URL" --bypass-warning || echo "Closing failed. The program is still changeable by $DEPLOYER; close it by hand to recover its SOL."
  close_hook
  exit 1
fi

echo "--- 3. make the program final"
solana program set-upgrade-authority "$PROGRAM_ID" --final -k "$DEPLOYER_KEY" -u "$RPC_URL"
solana program show "$PROGRAM_ID" -u "$RPC_URL" -k "$DEPLOYER_KEY" | tee /tmp/jisr-program-show.txt
if ! grep -qi "Authority: none" /tmp/jisr-program-show.txt; then
  echo "The program still has an upgrade authority. It is NOT final."
  exit 1
fi
if [ -n "$HOOK_ID" ]; then
  solana program set-upgrade-authority "$HOOK_ID" --final -k "$DEPLOYER_KEY" -u "$RPC_URL"
  solana program show "$HOOK_ID" -u "$RPC_URL" -k "$DEPLOYER_KEY" | tee /tmp/jisr-hook-show.txt
  if ! grep -qi "Authority: none" /tmp/jisr-hook-show.txt; then
    echo "The transfer-check program still has an upgrade authority. It is NOT final."
    exit 1
  fi
  echo "JISR_HOOK_ID=$HOOK_ID"
fi
echo "JISR_PROGRAM_ID=$PROGRAM_ID"
