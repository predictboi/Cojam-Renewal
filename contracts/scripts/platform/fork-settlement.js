// Checks the exact contracts just created in the ephemeral preflight. Nothing
// here is connected to a signer or an external RPC that can submit transactions.
const assert = require("node:assert/strict");
const { ethers, network } = require("hardhat");
const { time, setBalance } = require("@nomicfoundation/hardhat-network-helpers");

module.exports = async function rehearseSettlement(predict, operator) {
  assert.equal(process.env.FORK_DRY_RUN, "1");
  assert.equal(network.name, "hardhat");
  assert.equal((await ethers.provider.getNetwork()).chainId, 31337n);
  const actor = await ethers.getImpersonatedSigner(operator);
  await setBalance(operator, ethers.parseEther("2"));
  const [user] = await ethers.getSigners();
  const op = predict.connect(actor);
  const player = predict.connect(user);
  const day = Math.floor(await time.latest() / 86400) + 1;
  const closesAt = (day + 1) * 86400;
  const resolvesAt = closesAt + 3600;
  await op.registerPlayer(user.address, ethers.ZeroAddress);
  await op.createDay(day, Array.from({ length: 5 }, (_, i) => ({
    closesAt, resolvesAt, contentHash: ethers.id("local rehearsal " + i),
  })));
  await time.increaseTo(day * 86400);
  const first = day * 5;
  for (let i = 0; i < 5; i++) await player.predict(first + i, 1);
  assert.equal(await predict.balanceOf(user.address), 75n);
  await time.increaseTo(resolvesAt);
  for (let i = 0; i < 4; i++) await op.setOutcome(first + i, 1);
  const retry = async name => assert.rejects(op.settle.staticCall(user.address, day),
    e => predict.interface.parseError(e.data?.data ?? e.data)?.name === name);
  await retry("NotReadyToSettle");
  await time.increase(3600);
  await op.settleMany([user.address, user.address], day);
  assert.equal(await predict.balanceOf(user.address), 235n);
  await retry("NotReadyToSettle");
  // A delayed source confirms the last question a day later.
  await time.increase(86400);
  await op.setOutcome(first + 4, 1);
  await retry("NotReadyToSettle");
  await time.increase(3600);
  await op.settle(user.address, day);
  await retry("AlreadySettled");
  assert.equal(await predict.balanceOf(user.address), 275n);
  assert.equal(await predict.totalSupply(), 275n);
  console.log("  fork settlement passed: 75 completion, four hits to 235, delayed fifth to 275, duplicate rejected");
};
