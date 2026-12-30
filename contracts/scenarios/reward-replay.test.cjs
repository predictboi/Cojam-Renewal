// Run with Node 24 after compilation. Compare the exact original QA transaction
// sequence, including fees, rather than comparing two replays of the new code.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const publish = require("./automated.cjs");

for (const [date, completion, hit, digest] of [
  ["22", 100, 50, "64bf7f3352f1dcf391bf202510e6cf5ea1df2ade8cdedc63b361f1e0e1c2ee6a"],
  ["23", 75, 40, "5c2a7829554f93fc3e1909bf010d8e82475f57f818448156e3928a178f8ca93a"],
]) {
  test(`staging 964b38b9 transaction prefix and ${completion}/${hit} rewards on Dec ${date}`, async () => {
    const text = { title: "Test", rule: "Rule", left: "No", right: "Yes" };
    const markets = Array.from({ length: 5 }, (_, i) => ({
      source: "Test", sourceUrl: "https://example.com/" + i, text: { ko: text, en: text, ja: text },
    }));
    const job = await publish({ id: "world-2026-12-" + date, stagingOnly: true, markets }, "a".repeat(64));
    const cast = await job.play();
    await cast.close();
    const pay = await cast.pay([1, 2, 1, 2, 2], [0, 3, 1, 4, 2]);
    for (const account of pay.accounts) assert.equal(account.score, completion + account.hits * hit);
    const txs = [job.publication.createdTx, cast.ballots.flatMap(b => b.txs),
      pay.resolutionTx, pay.settlements.map(s => s.tx), pay.airdropTx];
    assert.equal(createHash("sha256").update(JSON.stringify(txs)).digest("hex"), digest);
  });
}
