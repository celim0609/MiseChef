import test from "node:test";
import assert from "node:assert/strict";
import {
  ownLunchOrderDetails,
  lunchParticipation,
} from "./lunchGroupCustomerView.js";
import { priceLunchCart } from "./lunchGroupDelivery.js";
import {
  fixtureData,
  fixtureConfig,
  fixturePlaces,
} from "../scripts/lunch-group-preview/fixture.mjs";
import { getWeeklyDates } from "./storeWeeklyMealPlan.js";
const data = fixtureData(),
  dates = getWeeklyDates(fixtureConfig(data).dates[0]);
test("single-day projection keeps purchased quantities, thumbnails, add-ons and notes without exposing private payment evidence", () => {
  const priced = priceLunchCart({
    ...data,
    config: fixtureConfig(data),
    selections: [
      {
        productId: "lunch-chicken",
        quantity: 2,
        selectedOptions: [
          { groupId: "lunch-extras", optionId: "rice", quantity: 2 },
          { groupId: "lunch-extras", optionId: "egg" },
        ],
      },
    ],
  });
  const member = {
    ...priced,
    addresses: { [dates[0]]: { ...fixturePlaces.home, unit: "A-03" } },
    notes: "No cutlery, please.",
    phone: "+601100000002",
    receipt: { path: "PRIVATE", hash: "SECRET" },
  };
  const before = structuredClone(member),
    view = ownLunchOrderDetails(member);
  assert.equal(view.deliveryDays[0].items[0].quantity, 2);
  assert.ok(view.deliveryDays[0].items[0].photoUrl);
  assert.equal(view.deliveryDays[0].items[0].options[0].quantity, 2);
  assert.equal(view.notes, member.notes);
  assert.equal(view.deliveryDays[0].address.unit, "A-03");
  assert.doesNotMatch(JSON.stringify(view), /PRIVATE|SECRET|601100/);
  assert.deepEqual(member, before);
});
test("weekly projection groups exact purchased meals by date, with date-specific add-ons and exchanges and the existing discount", () => {
  const priced = priceLunchCart({
    ...data,
    config: fixtureConfig(data, { duration: "week", dates }),
    selections: [
      {
        productId: "weekly-lunch",
        quantity: 1,
        healthyLunchWeekMonday: dates[0],
        selectedMealOptions: [
          { serviceDate: dates[1], optionGroupId: "extras", optionId: "egg" },
          {
            serviceDate: dates[2],
            optionGroupId: "rice-exchange",
            optionId: "brown-rice",
          },
        ],
      },
    ],
  });
  const view = ownLunchOrderDetails({
    ...priced,
    notes: "Label each day.",
    addresses: Object.fromEntries(
      dates.map((date, i) => [
        date,
        { ...fixturePlaces.home, unit: `Day ${i + 1}` },
      ]),
    ),
  });
  assert.equal(view.deliveryDays.length, 5);
  assert.equal(view.deliveryDays[0].items[0].name, "Monday herb chicken");
  assert.equal(view.deliveryDays[0].items[0].options.length, 0);
  assert.equal(view.deliveryDays[1].items[0].options[0].name, "Extra egg");
  assert.equal(view.deliveryDays[2].items[0].options[0].label, "Exchange");
  assert.equal(
    view.deliveryDays[2].items[0].options[0].name,
    "Brown rice instead of white rice",
  );
  assert.equal(view.pricing.discounts[0].amountMinor, 950);
  assert.equal(view.pricing.mealSubtotalMinor, 6750);
  assert.equal(priced.mealMinor, 5800);
  assert.equal(view.deliveryDays[4].address.unit, "Day 5");
});
test("invitation availability follows existing capacity/deadlines; no invitation after permanent closure", () => {
  const now = new Date("2027-01-01T10:00:00Z"),
    g = {
      status: "collecting",
      cutoff: "2027-01-01T11:00:00Z",
      replacementCutoff: "2027-01-01T15:00:00Z",
    };
  assert.equal(lunchParticipation(g, [{ slots: 1 }], now).accepting, true);
  assert.equal(lunchParticipation(g, [{ slots: 0 }], now).accepting, false);
  assert.equal(
    lunchParticipation({ ...g, status: "closed" }, [{ slots: 1 }], now)
      .replacements,
    true,
  );
  assert.equal(
    lunchParticipation(
      { ...g, status: "closed" },
      [{ slots: 1 }],
      new Date("2027-01-01T15:00:00Z"),
    ).permanentlyClosed,
    true,
  );
  assert.equal(
    lunchParticipation({ ...g, status: "finalized" }, [{ slots: 1 }], now)
      .replacements,
    false,
  );
});
