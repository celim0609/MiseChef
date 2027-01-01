import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import Module from "node:module";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
const root = fileURLToPath(new URL("../", import.meta.url));
const output = await build({
  entryPoints: [root + "src/modules/store/LunchCustomerOrderView.tsx"],
  bundle: true,
  format: "cjs",
  platform: "node",
  write: false,
  packages: "external",
  define: { "import.meta.env": "{}" },
  plugins: [
    {
      name: "isolated-service",
      setup(builder) {
        builder.onLoad({ filter: /lunchGroupService\.ts$/ }, () => ({
          contents: `export const money=n=>'RM '+(n/100).toFixed(2);export const lunchCall=()=>Promise.reject(Error('No network during rendering'));`,
          loader: "ts",
        }));
      },
    },
  ],
});
const mod = new Module(root + ".lunch-preview-data/order-view.cjs");
mod.filename = root + ".lunch-preview-data/order-view.cjs";
mod.paths = Module._nodeModulePaths(root);
mod._compile(output.outputFiles[0].text, mod.filename);
const View = mod.exports.default;
const dates = [
  "2027-01-04",
  "2027-01-05",
  "2027-01-06",
  "2027-01-07",
  "2027-01-08",
];
const base = {
  groupId: "sample-group",
  name: "Office Lunch",
  mode: "nearby",
  duration: "week",
  dates,
  window: { start: "11:30", end: "13:00" },
  cutoff: new Date(Date.now() + 3600000).toISOString(),
  replacementCutoff: new Date(Date.now() + 5 * 3600000).toISOString(),
  status: "collecting",
  storeSlug: "sample",
  sharePath: "/store/sample/group-delivery?group=sample-group",
  location: { formattedAddress: "PUBLIC CENTER ONLY" },
  freeDelivery: { enabled: true, threshold: 10, countBy: "meals" },
  days: dates.map((date) => ({
    date,
    reserved: 3,
    paid: 0,
    slots: 10,
    portions: 3,
    paidPortions: 0,
    addresses: 2,
    progress: 3,
    quoteMinor: 99999,
    estimateValid: false,
    estimatedFeeMinor: 200,
  })),
  participation: {
    accepting: true,
    replacements: false,
    permanentlyClosed: false,
  },
  mine: {
    status: "pending",
    mealMinor: 5800,
    notes: "No cutlery, please.",
    pricing: {
      mealSubtotalMinor: 6750,
      discounts: [{ label: "Weekly Lunch discount", amountMinor: 950 }],
    },
    deliveryDays: dates.map((date, i) => ({
      date,
      address: { formattedAddress: "MY OWN HOME", unit: `Unit ${i + 1}` },
      items: [
        {
          name: [
            "Monday chicken",
            "Tuesday bowl",
            "Wednesday chicken",
            "Thursday rice",
            "Friday roast",
          ][i],
          photoUrl: "https://example.test/snapshot.png",
          quantity: 1,
          options:
            i === 1
              ? [{ label: "Add-on", name: "Extra egg", quantity: 1 }]
              : i === 2
                ? [{ label: "Exchange", name: "Brown rice", quantity: 1 }]
                : [],
        },
      ],
    })),
    orderNumber: "MC-0101-ABCD",
    orderId: "order",
    paidAt: new Date().toISOString(),
  },
  paymentMethod: {
    name: "DuitNow QR",
    qrCodeUrl: "https://example.test/merchant.png",
    instructions: "Existing merchant QR",
  },
};
const financial = {
  mealMinor: 5800,
  deliveryMinor: 1000,
  totalMinor: 6800,
  paymentDeadline: new Date(Date.now() + 2 * 3600000).toISOString(),
  days: Object.fromEntries(
    dates.map((date) => [
      date,
      { mealMinor: 1160, deliveryMinor: 200, freeDeliveryApproved: false },
    ]),
  ),
};
const render = (changes = {}) =>
  renderToStaticMarkup(
    React.createElement(View, {
      group: { ...base, ...changes },
      busy: false,
      perform: async () => {},
      setError: () => {},
      setNotice: () => {},
    }),
  );
test("all four sections appear visibly in order with one customer-friendly status and no expansion needed", () => {
  const html = render();
  let previous = -1;
  for (const title of [
    "Delivery Details",
    "Your Order",
    "Group Summary",
    "Payment Summary",
  ]) {
    const index = html.indexOf(">" + title + "</h2>");
    assert.ok(index > previous, title);
    previous = index;
  }
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.match(html, /Reservation Confirmed/);
  assert.doesNotMatch(
    html,
    /<details|Latest route quote|refresh required|999.99/,
  );
});
test("weekly order shows all dates, purchased meals, thumbnails, options, exchanges and notes with only own addresses", () => {
  const html = render();
  for (const name of [
    "Monday chicken",
    "Tuesday bowl",
    "Wednesday chicken",
    "Thursday rice",
    "Friday roast",
    "Extra egg",
    "Brown rice",
    "No cutlery, please.",
    "MY OWN HOME",
    "Unit 5",
  ])
    assert.ok(html.includes(name));
  assert.equal((html.match(/<img /g) || []).length, 5);
  assert.doesNotMatch(html, /PUBLIC CENTER ONLY/);
  assert.match(html, /Weekly Lunch discount/);
  assert.match(html, /−RM 9.50/);
  assert.match(html, /Estimated total/);
});
test("single-day order stays complete without displaying other weekly service dates", () => {
  const html = render({
    duration: "day",
    dates: [dates[0]],
    days: [base.days[0]],
    mine: { ...base.mine, deliveryDays: [base.mine.deliveryDays[0]] },
  });
  assert.match(html, /Monday chicken/);
  assert.doesNotMatch(html, /Tuesday bowl|Wednesday chicken|Unit 5/);
});
test("Awaiting Payment uses finalized per-date fees and the merchant QR, without technical quote warnings", () => {
  const html = render({
    status: "closed",
    participation: {
      accepting: false,
      replacements: false,
      permanentlyClosed: false,
    },
    mine: { ...base.mine, status: "awaiting_payment", financial },
  });
  assert.match(html, /Awaiting Payment/);
  assert.match(html, /Finalized total/);
  assert.match(html, /RM 68.00/);
  assert.match(html, /Save QR|Upload Payment Receipt/);
  assert.equal((html.match(/<dt>Delivery · /g) || []).length, 5);
  assert.doesNotMatch(html, /Latest route quote|refresh required|999.99/);
});
test("Payment Under Review retains complete order and amount without requesting another payment", () => {
  const html = render({
    status: "closed",
    mine: {
      ...base.mine,
      status: "payment_review",
      financial,
      receipt: { fileName: "proof.png", uploadedAt: new Date().toISOString() },
    },
  });
  assert.match(html, /Payment Under Review/);
  assert.match(html, /proof.png/);
  assert.match(html, /Wednesday chicken/);
  assert.match(html, /RM 68.00/);
  assert.doesNotMatch(
    html,
    /Upload Payment Receipt|Merchant payment QR|Pay by/,
  );
});
test("paid/permanently closed page shows the order reference and total paid with no invitation actions", () => {
  const html = render({
    status: "finalized",
    participation: {
      accepting: false,
      replacements: false,
      permanentlyClosed: true,
    },
    mine: { ...base.mine, status: "paid", financial },
  });
  assert.match(html, /Order Confirmed — Fully Paid/);
  assert.match(html, /Total paid/);
  assert.match(html, /MC-0101-ABCD/);
  assert.doesNotMatch(
    html,
    /Copy group link|WhatsApp|Save group QR|Join Group|Upload Payment Receipt|Pay by|Estimated total/,
  );
});
test("open groups retain sharing; expired payment and closed participation never invite a late payment", () => {
  assert.match(render(), /Copy group link|WhatsApp|Save group QR/);
  const html = render({
    status: "closed",
    participation: {
      accepting: false,
      replacements: false,
      permanentlyClosed: true,
    },
    mine: {
      ...base.mine,
      status: "awaiting_payment",
      financial: { ...financial, paymentDeadline: "2000-01-01T00:00:00Z" },
    },
  });
  assert.match(html, /Reservation Expired/);
  assert.match(html, /Monday chicken/);
  assert.doesNotMatch(
    html,
    /Upload Payment Receipt|Merchant payment QR|Copy group link|WhatsApp|Save group QR/,
  );
});
