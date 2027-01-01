import { beforeEach, expect, it } from "vitest";
import type { Address, PublicClient } from "viem";
import { addresses } from "../../../shared/addresses/index.ts";
import type { Config } from "../../src/config/index.ts";
import { verifyPlatformContracts } from "../../src/chain/preflight.ts";

const addr = (n: number): Address => `0x${String(n).repeat(40)}`;
const [ct, predict, staking, predictLogic, owner, operator, pauser, payer] = [1,2,3,4,5,6,7,8].map(addr);
const cfg = {
  network: "kaia", env: { APP_FEE_PAYER_ADDRESS: payer }, addresses: { ct, predict, staking },
  deployBlocks: { predict: 100, staking: 110 },
} as unknown as Config;

beforeEach(() => {
  const saved = addresses.kaia;
  addresses.kaia = { ...saved, ct, predict, staking, predictLogic, owner, treasury: owner, operator, pauser,
    predictDeployBlock: 100, stakingDeployBlock: 110 };
  return () => { addresses.kaia = saved; };
});

// Only read calls are supported. No provider, private keys or on-chain actions.
function rpc(fault = ""): PublicClient {
  return {
    getCode: async ({ address, blockNumber }: { address: Address; blockNumber?: bigint }) => {
      if (address === predictLogic && fault === "library") return undefined;
      if (blockNumber !== undefined && blockNumber < (address === predict ? 100n : 110n)) return undefined;
      return "0x1234";
    },
    readContract: async ({ functionName, address, args }: { functionName: string; address: Address; args: string[] }) => {
      switch (functionName) {
        case "decimals": return 18;
        case "CT": return ct;
        case "params": return { completionPoints: 75n, hitPoints: 40n, settleDelay: 3600n, pointsPerCT: 1000n, treasury: owner };
        case "lockDuration": return fault === "short" && Number(args[0]) === 2 ? 60n :
          [30n, 90n, 180n, 365n][Number(args[0])]! * 86400n;
        case "OPERATOR_ROLE": return "operator";
        case "PAUSER_ROLE": return "pause";
        case "owner":
        case "treasury": return owner;
        case "hasRole": {
          const [role, who] = args;
          if (who === payer) return fault === "payer-" + role && address === (role === "operator" ? predict : staking);
          if (role === "operator") return address === predict && who === operator && fault !== "operator";
          if (role === "pause") return address === staking ? who === pauser && fault !== "staking" : who === operator && fault !== "predict";
        }
      }
      throw Error("Unexpected read: " + functionName);
    },
  } as unknown as PublicClient;
}

it("verifies deployment and roles independently of the worker signing key", async () => {
  await expect(verifyPlatformContracts(cfg, rpc())).resolves.toBeUndefined();
});
it.each([
  ["library", "no contract code"],
  ["short", "staking lock schedule"],
  ["operator", "operator or pauser permissions"],
  ["predict", "operator or pauser permissions"],
  ["staking", "operator or pauser permissions"],
  ["payer-pause", "fee payer has pause permissions"],
  ["payer-operator", "fee payer and operator must be separate"],
])("refuses an invalid deployment or wallet role (%s)", async (fault, reason) => {
  await expect(verifyPlatformContracts(cfg, rpc(fault))).rejects.toThrow(reason);
});
