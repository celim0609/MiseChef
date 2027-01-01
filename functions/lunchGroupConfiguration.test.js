import assert from "node:assert/strict";
import test from "node:test";
import {
  lunchDeadlines,
  malaysiaInput,
  malaysiaInstant,
  fixedFeeMinor,
  defaultLunchEligibility,
} from "./lunchGroupConfiguration.js";
import { validateLunchConfig } from "./lunchGroupDelivery.js";
import {
  fixtureData,
  fixtureConfig,
  fixturePlaces,
} from "../scripts/lunch-group-preview/fixture.mjs";
test("Malaysia cutoff defaults cross midnight and always add two hours per deadline", () => {
  const d = lunchDeadlines({ cutoff: "2027-01-03T23:00" });
  assert.equal(d.cutoff, "2027-01-03T15:00:00.000Z");
  assert.equal(malaysiaInput(d.paymentDeadline), "2027-01-04T01:00");
  assert.equal(malaysiaInput(d.replacementCutoff), "2027-01-04T03:00");
  const changed = lunchDeadlines({
    cutoff: "2027-01-03T20:00",
    paymentDeadline: "2027-01-04T02:00",
  });
  assert.equal(malaysiaInput(changed.replacementCutoff), "2027-01-04T04:00");
});
test("empty fixed fees never become zero and fractional sen are rejected", () => {
  for (const value of [
    "",
    " ",
    null,
    undefined,
    "1.001",
    "-1",
    "1e3",
    "Infinity",
  ])
    assert.throws(() => fixedFeeMinor(value));
  assert.equal(fixedFeeMinor("0"), 0);
  assert.equal(fixedFeeMinor("12.90"), 1290);
  assert.equal(fixedFeeMinor("12.9"), 1290);
});
test("invalid calendar dates and timezone-ambiguous ISO timestamps are rejected", () => {
  for (const input of [
    "2027-02-30T10:00",
    "2027-01-01T25:00",
    "2027-01-01T10:00:00",
    "bad",
  ])
    assert.throws(() => malaysiaInstant(input));
  assert.equal(malaysiaInstant("2027-01-01T10:00"), "2027-01-01T02:00:00.000Z");
});
test("server defaults deadlines/capacity/subsidy; the replacement cutoff precedes first Malaysia service time", () => {
  const base = {
    ...fixtureConfig(fixtureData()),
    location: fixturePlaces.office,
  };
  delete base.paymentDeadline;
  delete base.replacementCutoff;
  delete base.capacity;
  delete base.maxSubsidyMinor;
  const result = validateLunchConfig(base);
  assert.equal(
    Date.parse(result.paymentDeadline) - Date.parse(result.cutoff),
    7200000,
  );
  assert.equal(result.capacity, 20);
  assert.equal(result.maxSubsidyMinor, 3000);
  assert.throws(() =>
    validateLunchConfig({ ...base, cutoff: `${base.dates[0]}T10:30` }),
  );
  assert.throws(() =>
    validateLunchConfig({ ...base, feeMode: "fixed", fixedFeeInput: "" }),
  );
  assert.throws(() =>
    validateLunchConfig({
      ...base,
      mode: "nearby",
      feeMode: "fixed",
      fixedFeeInput: "10",
    }),
  );
});
test("defaults reuse the reviewed main lunch allowlist and existing weekly plans, excluding other Store items", () => {
  const data = fixtureData();
  assert.deepEqual(
    defaultLunchEligibility(data.products, { "lunch-chicken": 1 }),
    { "lunch-chicken": 1, "weekly-lunch": 1 },
  );
  assert.equal(
    defaultLunchEligibility(data.products, { drink: 0 }).drink,
    undefined,
  );
});
