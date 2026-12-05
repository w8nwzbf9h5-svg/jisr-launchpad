#!/usr/bin/env bash
# Deploys the classic-curve (casino) program to a Solana network, starts it, and makes it final.
# Used by the devnet and mainnet deployment workflows, and rehearsed against a local node on every
# change by .github/workflows/solana.yml, so these exact commands are tested.
#
# Needs in the environment:
#   RPC_URL          the network
#   DEPLOYER_KEY     key file that pays for the deployment
#   CASINO_KEY       key file of the program's address (the program must have been built for it)
#   CASINO_SO        the built program
#   PLATFORM_WALLET  receives the launchpad's part of the fee (0.50%)
#   ADMIN_WALLET     becomes the admin once it accepts on the classic-curve page (may be the deployer itself)
# Optional:
#   PRIORITY         extra fee, in micro-lamports per compute unit, to get through a busy network
#
# Order matters:
#   1. deploy, still changeable;
#   2. start the program and read its settings back (scripts/solana-casino-start.js). Only the deployer can
#      start it: the program checks that the sender is still its upgrade authority;
#   3. only if the settings are ours: remove the upgrade authority, so nobody can ever change the program.
# If step 2 fails the program is taken down, its SOL comes back to the deployer, and nothing was made final.
set -euo pipefail
: "${RPC_URL:?}" "${DEPLOYER_KEY:?}" "${CASINO_KEY:?}" "${CASINO_SO:?}" "${PLATFORM_WALLET:?}" "${ADMIN_WALLET:?}"
here="$(cd "$(dirname "$0")" && pwd)"
CASINO_ID="$(solana address -k "$CASINO_KEY")"
DEPLOYER="$(solana address -k "$DEPLOYER_KEY")"
echo "Deploying the classic-curve program $CASINO_ID from $DEPLOYER"

fee=()
if [ -n "${PRIORITY:-}" ] && [ "${PRIORITY}" != "0" ]; then fee=(--with-compute-unit-price "$PRIORITY"); fi

echo "--- 1. deploy (still changeable)"
buffer_key="$(mktemp -u /tmp/casino-buffer-XXXXXX.json)"
solana-keygen new --no-bip39-passphrase --silent --force -o "$buffer_key"
trap 'rm -f "$buffer_key"' EXIT
if ! solana program deploy "$CASINO_SO" --program-id "$CASINO_KEY" --buffer "$buffer_key" -k "$DEPLOYER_KEY" -u "$RPC_URL" --max-sign-attempts 60 "${fee[@]}"; then
  echo "The upload did not finish. Returning what was paid for it to $DEPLOYER."
  solana program close --buffers -k "$DEPLOYER_KEY" -u "$RPC_URL" || echo "Closing the upload account failed. Its SOL is still controlled by $DEPLOYER: run 'solana program close --buffers' with that key."
  exit 1
fi

# Used only by the rehearsal to play a stranger who tries to start the program before we do.
if [ -n "${REHEARSAL_AFTER_DEPLOY:-}" ]; then
  echo "--- rehearsal only: $REHEARSAL_AFTER_DEPLOY"
  RPC_URL="$RPC_URL" CASINO_PROGRAM_ID="$CASINO_ID" bash -c "$REHEARSAL_AFTER_DEPLOY" || echo "(the rehearsal command failed, as it should)"
fi

echo "--- 2. start the program and check its settings"
if ! RPC_URL="$RPC_URL" CASINO_PROGRAM_ID="$CASINO_ID" PRIORITY="${PRIORITY:-0}" node "$here/solana-casino-start.js" "$DEPLOYER_KEY" "$PLATFORM_WALLET" "$ADMIN_WALLET"; then
  echo "The program could not be started with our settings. Taking it down; its SOL returns to $DEPLOYER."
  solana program close "$CASINO_ID" -k "$DEPLOYER_KEY" -u "$RPC_URL" --bypass-warning || echo "Closing failed. The program is still changeable by $DEPLOYER; close it by hand to recover its SOL."
  exit 1
fi

echo "--- 3. make the program final"
solana program set-upgrade-authority "$CASINO_ID" --final -k "$DEPLOYER_KEY" -u "$RPC_URL"
solana program show "$CASINO_ID" -u "$RPC_URL" -k "$DEPLOYER_KEY" | tee /tmp/casino-program-show.txt
if ! grep -qi "Authority: none" /tmp/casino-program-show.txt; then
  echo "The program still has an upgrade authority. It is NOT final."
  exit 1
fi
echo "JISR_CASINO_ID=$CASINO_ID"
