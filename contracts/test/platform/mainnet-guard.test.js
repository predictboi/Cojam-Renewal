const { expect } = require("chai");
const { ethers } = require("hardhat");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { START_NONCE, requireFreshLaunch, nextAddress, startJournal, recordDeployment } = require("../../scripts/platform/mainnet-guard");

describe("Kaia launch safety on the local EVM", function () {
  let output;
  beforeEach(function () {
    output = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "cojam-guard-")), "platform.json");
  });
  const read = () => fs.readFileSync(output + ".progress", "utf8").trim().split("\n").map(line => JSON.parse(line));

  it("rejects incomplete or completed launch records, including from shared configuration", function () {
    requireFreshLaunch({}, output);
    for (const key of ["predictLogic", "predict", "staking", "predictDeployBlock", "stakingDeployBlock"]) {
      expect(() => requireFreshLaunch({ [key]: "present" }, output)).to.throw("Existing platform");
    }
    fs.writeFileSync(output, "{}");
    expect(() => requireFreshLaunch({}, output)).to.throw("already started");
  });

  it("guards against changed on-chain nonce, pending transactions and existing bytecode even without local files", async function () {
    const deployer = ethers.ZeroAddress;
    const provider = { getTransactionCount: async () => START_NONCE, getCode: async () => "0x" };
    const check = () => nextAddress(provider, deployer, START_NONCE);
    expect(await check()).to.equal(ethers.getCreateAddress({ from: deployer, nonce: START_NONCE }));
    provider.getCode = async () => "0x01";
    await expect(check()).to.be.rejectedWith("Existing code");
    for (const changed of ["pending", "latest"]) {
      provider.getTransactionCount = async (_, tag) => tag === changed ? START_NONCE + 1 : START_NONCE;
      await expect(check()).to.be.rejectedWith("Unexpected deployer nonce");
    }
  });

  it("journals before sending and blocks a concurrent start or retry after losing the send response", async function () {
    const append = startJournal(output, { chainId: 31337 });
    await expect(recordDeployment(append, { key: "predictLogic" }, async () => {
      expect(read().map(e => e.phase)).to.deep.equal(["started", "intent"]);
      throw new Error("lost response");
    })).to.be.rejectedWith("lost response");
    expect(() => startJournal(output, {})).to.throw("EEXIST");
    expect(() => requireFreshLaunch({}, output)).to.throw("already started");
  });

  it("persists the transaction hash before waiting for a receipt", async function () {
    const append = startJournal(output, {});
    await expect(recordDeployment(append, { key: "predict" }, async () => ({
      deploymentTransaction: () => ({
        hash: "test", nonce: 5, wait: async () => {
          expect(read().at(-1)).to.include({ phase: "submitted", tx: "test", nonce: 5 });
          throw new Error("confirmation unavailable");
        },
      }),
    }))).to.be.rejectedWith("confirmation unavailable");
    expect(() => requireFreshLaunch({}, output)).to.throw("already started");
  });

  it("saves the real local receipt immediately and refuses a mismatched deployment plan", async function () {
    const append = startJournal(output, {});
    const factory = await ethers.getContractFactory("PredictLogic");
    const nonce = await factory.runner.getNonce();
    const address = ethers.getCreateAddress({ from: factory.runner.address, nonce });
    const step = { key: "predictLogic", address, nonce };
    const { receipt } = await recordDeployment(append, step, () => factory.deploy({ nonce }));
    expect(read().at(-1).receipt).to.include({ contractAddress: address, status: 1, hash: receipt.hash });
    await expect(recordDeployment(append, step, () => factory.deploy())).to.be.rejectedWith("differs from the plan");
    expect(read().filter(e => e.phase === "mined")).to.have.length(2);
  });
});
