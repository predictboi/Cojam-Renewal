// Launch-specific protections. Changing the deployer history requires a fresh
// review of the wallet and the receipts, even from an entirely new checkout.
const fs = require("node:fs");
const path = require("node:path");
const { getCreateAddress } = require("ethers");

// deployment history in deployments/kaia.json: token, test swap, retired swap,
// current swap. A later nonce may be a partially completed platform launch.
const START_NONCE = 4;

function requireFreshLaunch(shared, output) {
  if (fs.existsSync(output) || fs.existsSync(output + ".progress")) {
    throw new Error("Deployment already started. Reconcile the journal, receipts and chain before recovery.");
  }
  if (["predictLogic", "predict", "staking", "predictDeployBlock", "stakingDeployBlock"].some(k => shared[k] != null)) {
    throw new Error("Existing platform deployment in shared Kaia addresses. Reconcile on chain.");
  }
}

async function nextAddress(provider, deployer, nonce) {
  const [latest, pending] = await Promise.all(["latest", "pending"].map(tag =>
    provider.getTransactionCount(deployer, tag)));
  if (latest !== nonce || pending !== nonce) throw new Error(
    `Unexpected deployer nonce (latest ${latest}, pending ${pending}, expected ${nonce}). Reconcile before recovery.`);
  const address = getCreateAddress({ from: deployer, nonce });
  if ((await provider.getCode(address)) !== "0x") throw new Error("Existing code at " + address);
  return address;
}

function syncDirectory(file) {
  const dir = fs.openSync(path.dirname(file), "r");
  try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); }
}

// Exclusive creation prevents concurrent launches. Never clear the journal on
// failure: even a lost send response may represent an accepted transaction.
function startJournal(output, plan) {
  const file = output + ".progress";
  const fd = fs.openSync(file, "wx", 0o600);
  function append(event) {
    fs.writeFileSync(fd, JSON.stringify({ at: new Date().toISOString(), ...event }) + "\n");
    fs.fsyncSync(fd);
  }
  append({ phase: "started", ...plan });
  syncDirectory(file);
  return append;
}

async function recordDeployment(append, step, send) {
  append({ phase: "intent", ...step });
  const contract = await send();
  const tx = contract.deploymentTransaction();
  append({ phase: "submitted", key: step.key, tx: tx.hash, nonce: tx.nonce });
  let receipt;
  try {
    receipt = await tx.wait();
  } catch (error) {
    if (error.receipt) append({ phase: "failed", key: step.key, receipt: error.receipt.toJSON() });
    throw error;
  }
  if (!receipt) throw new Error("Missing deployment receipt");
  append({ phase: "mined", key: step.key, receipt: receipt.toJSON() });
  if (receipt.status !== 1 || tx.nonce !== step.nonce || receipt.hash !== tx.hash ||
      receipt.contractAddress?.toLowerCase() !== step.address.toLowerCase()) {
    throw new Error("Deployment receipt differs from the plan for " + step.key);
  }
  return { contract, receipt };
}

module.exports = { START_NONCE, requireFreshLaunch, nextAddress, startJournal, recordDeployment };
