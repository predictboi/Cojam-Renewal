// Read-only startup check. No signer, database migration or transaction replay may
// start before both private RPCs and the wallet-facing RPC have been checked.
import { createPublicClient, http, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { addresses } from "../../../shared/addresses/index.ts";
import { reducedRewards } from "../../../shared/src/rewardPolicy.ts";
import { ConfigError, PUBLIC_RPC, type Config } from "../config/index.ts";
import { cojamPredictAbi, cojamStakingAbi, erc20Abi } from "./abi.ts";

function requireMatch(ok: boolean, detail: string): asserts ok {
  if (!ok) throw new ConfigError("Deployment check failed: " + detail);
}

async function verifyCode(client: PublicClient, address: Address, height?: number) {
  const current = await client.getCode({ address });
  requireMatch(!!current && current !== "0x", "no contract code at " + address);
  if (height === undefined) return;
  // A valid deployment height has no preceding code and the current runtime at
  // that block. A pruned node must not turn a guessed height into an approval.
  const blockNumber = BigInt(height);
  const [before, deployed] = await Promise.all([
    client.getCode({ address, blockNumber: blockNumber - 1n }),
    client.getCode({ address, blockNumber }),
  ]);
  requireMatch(!before && deployed === current, "deployment block for " + address);
}

export async function verifyPlatformContracts(cfg: Config, client: PublicClient) {
  const { ct, predict, staking } = cfg.addresses;
  requireMatch(!!(ct && predict && staking), "missing address");
  await Promise.all([
    verifyCode(client, ct),
    verifyCode(client, predict, cfg.deployBlocks.predict),
    verifyCode(client, staking, cfg.deployBlocks.staking),
  ]);
  const p = { address: predict, abi: cojamPredictAbi };
  const s = { address: staking, abi: cojamStakingAbi };
  const [decimals, tokenP, tokenS, params, duration, operatorRole] = await Promise.all([
    client.readContract({ address: ct, abi: erc20Abi, functionName: "decimals" }),
    client.readContract({ ...p, functionName: "CT" }),
    client.readContract({ ...s, functionName: "CT" }),
    client.readContract({ ...p, functionName: "params" }),
    client.readContract({ ...s, functionName: "lockDuration", args: [0n] }),
    client.readContract({ ...p, functionName: "OPERATOR_ROLE" }),
  ]);
  requireMatch(decimals === 18 && tokenP.toLowerCase() === ct && tokenS.toLowerCase() === ct, "CT binding");
  requireMatch(duration === 30n * 86400n, "staking lock duration");
  const hasOperatorRole = (account: Address) =>
    client.readContract({ ...p, functionName: "hasRole", args: [operatorRole, account] });
  const env = cfg.env;
  if (env.OPERATOR_PRIVATE_KEY) {
    const operator = privateKeyToAccount(env.OPERATOR_PRIVATE_KEY as Hex).address;
    if (cfg.network === "kaia") requireMatch(operator.toLowerCase() === addresses.kaia.operator?.toLowerCase(), "worker operator identity");
    requireMatch(await hasOperatorRole(operator), "worker is missing OPERATOR_ROLE");
  }
  if (cfg.network !== "kaia") return;
  requireMatch(
    Number(params.completionPoints) === reducedRewards.completionPoints &&
      Number(params.hitPoints) === reducedRewards.hitPoints &&
      Number(params.settleDelay) === 3600 && Number(params.pointsPerCT) === 1000,
    "mainnet reward, conversion or settlement policy",
  );
  const payer = env.APP_FEE_PAYER_ADDRESS;
  requireMatch(!!payer && !(await hasOperatorRole(payer)), "fee payer and operator must be separate");
  if (env.APP_FEE_PAYER_PRIVATE_KEY) {
    requireMatch(privateKeyToAccount(env.APP_FEE_PAYER_PRIVATE_KEY as Hex).address.toLowerCase() === payer, "fee payer identity");
  }
  const remainingLocks = await Promise.all([1n, 2n, 3n].map(index =>
    client.readContract({ ...s, functionName: "lockDuration", args: [index] })));
  requireMatch(remainingLocks.every((v, i) => v === [90n, 180n, 365n][i]! * 86400n), "staking lock schedule");
  const [ownerP, ownerS, treasury] = await Promise.all([
    client.readContract({ ...p, functionName: "owner" }),
    client.readContract({ ...s, functionName: "owner" }),
    client.readContract({ ...s, functionName: "treasury" }),
  ]);
  const manifest = addresses.kaia;
  const { predictLogic, operator, pauser } = manifest;
  requireMatch(!!(predictLogic && operator && pauser), "missing deployment roles or library");
  const [, predictPause, stakePause, approvedOperator] = await Promise.all([
    verifyCode(client, predictLogic),
    client.readContract({ ...p, functionName: "PAUSER_ROLE" }),
    client.readContract({ ...s, functionName: "PAUSER_ROLE" }),
    hasOperatorRole(operator),
  ]);
  const [canPausePredict, canPauseStaking, payerPredict, payerStaking] = await Promise.all([
    client.readContract({ ...p, functionName: "hasRole", args: [predictPause, operator] }),
    client.readContract({ ...s, functionName: "hasRole", args: [stakePause, pauser] }),
    client.readContract({ ...p, functionName: "hasRole", args: [predictPause, payer] }),
    client.readContract({ ...s, functionName: "hasRole", args: [stakePause, payer] }),
  ]);
  requireMatch(approvedOperator && canPausePredict && canPauseStaking, "operator or pauser permissions");
  requireMatch(!payerPredict && !payerStaking, "fee payer has pause permissions");
  requireMatch(ownerP === ownerS && ownerP.toLowerCase() === manifest.owner?.toLowerCase(), "mainnet admin");
  requireMatch(treasury === params.treasury && treasury.toLowerCase() === manifest.treasury?.toLowerCase(), "mainnet treasury");
  requireMatch(!(await hasOperatorRole(ownerP)) && ownerP.toLowerCase() !== payer, "admin and hot wallets must be separate");
}

export async function verifyProductionRpc(cfg: Config) {
  if (!cfg.isProduction) return;
  const walletRpc = cfg.env.PUBLIC_RPC_URL ?? PUBLIC_RPC[cfg.network];
  for (const [i, url] of [...new Set([...cfg.rpcUrls, walletRpc])].entries()) {
    try {
      const client = createPublicClient({ transport: http(url, { timeout: 8_000, retryCount: 1 }) });
      requireMatch(await client.getChainId() === cfg.chainId, "RPC chain ID");
      if (cfg.network === "kaia" || cfg.rpcUrls.includes(url)) await verifyPlatformContracts(cfg, client);
    } catch (err) {
      if (err instanceof ConfigError) throw err;
      // Provider errors can contain credentials or entire URLs.
      throw new ConfigError(`Could not verify RPC endpoint #${i + 1}. Check availability and historical code access.`);
    }
  }
}
