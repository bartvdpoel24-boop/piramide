import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { overviewName, resultName } from "./privacy.ts";

describe("privacy names", () => {
  const player = { name: "Bart", anonNo: 2, anonymous: false, anonymousResults: false };

  it("houdt de echte naam als niets aan staat", () => {
    assert.equal(overviewName(player), "Bart");
    assert.equal(resultName(player), "Bart");
  });

  it("zet sterretjes en een volgnummer op alle overzichten", () => {
    const hidden = { ...player, anonymous: true };
    assert.equal(overviewName(hidden), "**** 2");
    assert.equal(resultName(hidden), "**** 2");
  });

  it("verbergt alleen uitslagen als alleen die instelling aan staat", () => {
    const hidden = { ...player, anonymousResults: true };
    assert.equal(overviewName(hidden), "Bart");
    assert.equal(resultName(hidden), "**** 2");
  });
});
