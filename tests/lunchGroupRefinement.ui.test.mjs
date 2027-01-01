import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import Module from "node:module";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
const root = fileURLToPath(new URL("../", import.meta.url));
async function load(entry) {
  const output = await build({
    entryPoints: [root + entry],
    bundle: true,
    format: "cjs",
    platform: "node",
    write: false,
    packages: "external",
    define: { "import.meta.env": "{}" },
    plugins: [
      {
        name: "isolated-lunch-service",
        setup(builder) {
          builder.onLoad({ filter: /lunchGroupService\.ts$/ }, () => ({
            contents: `export const lunchLocal=true;export const lunchEnabled=true;export const money=n=>'RM '+(n/100).toFixed(2);export const statusLabel=s=>({pending:'Pending reservation',awaiting_payment:'Awaiting Payment',payment_review:'Payment Review',paid:'Paid'})[s]||s;export const lunchCall=()=>Promise.reject(new Error('No network during SSR'));`,
            loader: "ts",
          }));
        },
      },
    ],
  });
  const mod = new Module(root + ".lunch-preview-data/ssr.cjs");
  mod.filename = root + ".lunch-preview-data/ssr.cjs";
  mod.paths = Module._nodeModulePaths(root);
  mod._compile(output.outputFiles[0].text, mod.filename);
  return mod.exports.default;
}
const Payment = await load("src/modules/store/LunchReservationPayment.tsx"),
  Form = await load("src/modules/store/LunchCreateGroupForm.tsx");
const financial = {
  mealMinor: 1290,
  deliveryMinor: 501,
  totalMinor: 1791,
  paymentDeadline: "2027-01-03T08:00:00.000Z",
  days: {
    "2027-01-04": {
      mealMinor: 1290,
      deliveryMinor: 501,
      freeDeliveryApproved: false,
    },
  },
};
const base = {
  name: "Lunch",
  status: "closed",
  dates: ["2027-01-04"],
  days: [{ date: "2027-01-04", estimatedFeeMinor: 501 }],
  mine: {
    status: "pending",
    deliveryDays: [{ date: "2027-01-04", address: null, items: [] }],
    mealMinor: 1290,
    orderId: "order-1",
    orderNumber: "MC-0103-ABCD",
    receipt: { fileName: "sample.png", uploadedAt: "2027-01-03T07:00:00Z" },
  },
  paymentMethod: {
    name: "DuitNow QR",
    qrCodeUrl: "https://example.test/merchant-qr.png",
    instructions: "Existing merchant QR",
  },
};
const render = (status) =>
  renderToStaticMarkup(
    React.createElement(Payment, {
      group: {
        ...base,
        mine: {
          ...base.mine,
          status,
          ...(status === "pending" ? {} : { financial }),
        },
      },
      busy: false,
      perform: async () => {},
    }),
  );
test("Pending shows estimates and no payment controls", () => {
  const html = render("pending");
  assert.match(html, /Estimated total/);
  assert.match(html, /RM 17.91/);
  assert.doesNotMatch(
    html,
    /Upload Payment Receipt|Merchant payment QR|Total payable/,
  );
});
test("Awaiting Payment shows exact final amount and existing merchant QR with Save/Upload", () => {
  const html = render("awaiting_payment");
  for (const text of [
    "Finalized total",
    "RM 17.91",
    "Merchant payment QR",
    "Save QR",
    "Upload Payment Receipt",
    "Existing merchant QR",
  ])
    assert.ok(html.includes(text));
});
test("Payment Review protects evidence and contains no repeat-payment action", () => {
  const html = render("payment_review");
  assert.match(html, /Receipt submitted/);
  assert.match(html, /sample.png/);
  assert.match(html, /Your place stays reserved/);
  assert.doesNotMatch(
    html,
    /Upload Payment Receipt|Merchant payment QR|Total payable|Pay by/,
  );
});
test("Recorded/Paid shows confirmed order and paid amount, never an outstanding payable", () => {
  const html = render("paid");
  assert.match(html, /Payment Summary/);
  assert.match(html, /Total paid/);
  assert.match(html, /MC-0103-ABCD/);
  assert.doesNotMatch(
    html,
    /Total payable|Upload Payment Receipt|Pay by|Merchant payment QR/,
  );
});
test("Create Group primary form stays compact; eligibility/capacity/deadline overrides are collapsed", () => {
  const html = renderToStaticMarkup(
    React.createElement(Form, {
      storeId: "synthetic",
      onCreated: async () => {},
    }),
  );
  const primary = html.split("<details>")[0],
    advanced = html.split("<details>")[1];
  for (const label of [
    "Group name",
    "Delivery mode",
    "Delivery pricing",
    "Lalamove Auto Quote",
    "Reservation cutoff (MYT)",
  ])
    assert.ok(primary.includes(label));
  assert.doesNotMatch(
    primary,
    /Maximum participants|Maximum merchant subsidy|Payment deadline adjustment|Override existing lunch eligibility/,
  );
  for (const label of [
    "Advanced Settings",
    "Maximum participants",
    "Maximum merchant subsidy",
    "Payment deadline adjustment",
    "Replacement cutoff adjustment",
    "Override existing lunch eligibility",
  ])
    assert.ok(advanced.includes(label));
  assert.doesNotMatch(html, /<details open/);
});
