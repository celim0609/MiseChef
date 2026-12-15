import {calculatePosPricing,posPricingExpectation} from './storePromotionPricing.js';
import {createExternalPosOrder} from './externalPosOrders.js';
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildManualOrder,
  confirmManualPosPayment,
  saveManualPosOrder,
} from "./manualPosOrders.js";
const now = new Date("2026-10-18T04:00:00Z");
const store = {
  id: "s",
  workspaceId: "s",
  name: "GG Grab&Go",
  currency: "MYR",
  country: "MY",
  orderDays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
  earliestPickupDays: 0,
  maximumAdvanceDays: 30,
  unavailableDates: [],
  pickupOperatingHours: { start: "09:00", end: "18:00" },
};
const products = [
  {
    id: "prawn",
    storeId: "s",
    workspaceId: "s",
    name: "Vietnam Prawn Noodle Salad",
    price: 15,
    available: true,
    optionGroupIds: [],
  },
  {
    id: "burrito",
    storeId: "s",
    workspaceId: "s",
    name: "Chicken Burrito Bowl",
    price: 18,
    available: true,
    optionGroupIds: [],
  },
];
const checkout = { store, products, optionGroups: [], sets: [] };
const line = (id, date, quantity = 1) => ({
  selection: { productId: id, selectedOptions: [], unitPrice: 0 },
  date,
  time: "12:00",
  method: "pickup",
  quantity,
  notes: "",
});
const input = () => ({
  slug: "gg",
  storeId: "s",
  workspaceId: "s",
  requestId: "request-1234567890",
  source: "whatsapp",
  customerName: "Py",
  phone: "0164209116",
  lines: [line("prawn", "2026-10-19"), line("burrito", "2026-10-20", 2)],
});
test("Py manual order keeps one server-priced total and allocates Monday prawn and Tuesday burrito independently", () => {
  const result = buildManualOrder(
    { ...input(), payment: { status: "paid" }, total: 1 },
    checkout,
    now,
  );
  assert.equal(result.total, 51);
  assert.equal(result.fulfilments.length, 2);
  assert.deepEqual(
    result.fulfilments.map((d) => d.allocations),
    [[{ itemIndex: 0, quantity: 1 }], [{ itemIndex: 1, quantity: 2 }]],
  );
});
test("custom items mix across dates, preserve notes and optionally save only privately", () => {
  const result = buildManualOrder(
    {
      ...input(),
      lines: [
        ...input().lines,
        {
          custom: { name: "Special lunch", unitPrice: 12.5, savePrivate: true },
          quantity: 2,
          date: "2026-10-20",
          time: "12:00",
          method: "pickup",
          notes: "No chilli",
        },
      ],
    },
    checkout,
    now,
  );
  assert.equal(result.items[2].productId, "");
  assert.equal(result.total, 76);
  assert.equal(result.fulfilments[1].allocations.length, 2);
  assert.equal(result.privateItems[0].notes, "No chilli");
});
test("Owner manual Custom Item quantities use the canonical RM4 price and retain safe limits", () => {
  for (const quantity of [20, 21, 40, 100, 200]) {
    const result = buildManualOrder(
      { ...input(), lines: [{ ...line("prawn", "2026-10-19", quantity), selection: undefined, custom: { name: "Custom Item", unitPrice: 4 } }] },
      checkout, now, { owner: true },
    );
    assert.equal(result.total, 4 * quantity);
    assert.equal(result.items[0].lineTotal, 4 * quantity);
    assert.equal(result.fulfilments[0].allocations[0].quantity, quantity);
  }
  assert.throws(() => buildManualOrder({ ...input(), lines: [line("prawn", "2026-10-19", 10001)] }, checkout, now, { owner: true }), /10,000/);
  assert.throws(() => buildManualOrder({ ...input(), lines: [line("prawn", "2026-10-19", 1.5)] }, checkout, now, { owner: true }), /quantity/i);
});
test("privileged manual Custom Item accepts 10,000 and rejects 10,001", () => {
  const custom = quantity => ({ ...input(), lines: [{ ...line("prawn", "2026-10-19", quantity), selection: undefined, custom: { name: "Custom Item", unitPrice: 20 } }] });
  assert.equal(buildManualOrder(custom(10000), checkout, now, { owner: true }).total, 200000);
  assert.throws(() => buildManualOrder(custom(10001), checkout, now, { owner: true }), /10,000/);
});
test("privileged catalog quantities above 20 retain server pricing; other staff remains capped", () => {
  for (const quantity of [21, 40, 100, 200]) {
    const result = buildManualOrder({ ...input(), lines: [line("prawn", "2026-10-19", quantity)] }, checkout, now, { owner: true });
    assert.equal(result.total, 15 * quantity);
  }
  assert.throws(() => buildManualOrder({ ...input(), lines: [line("prawn", "2026-10-19", 21)] }, checkout, now), /1–20/);
});
test("manual preorder rejects invalid dates, same-day at Malaysia midnight, forged catalog items, invalid prices and quantities", () => {
  for (const date of ["2026-10-18", "2026-02-30", "2026-13-20", "garbage"])
    assert.throws(() =>
      buildManualOrder(
        { ...input(), lines: [line("prawn", date)] },
        checkout,
        now,
      ),
    );
  assert.throws(
    () =>
      buildManualOrder(
        { ...input(), lines: [line("prawn", "2026-10-19")] },
        checkout,
        new Date("2026-10-18T16:00:00Z"),
      ),
    /advance/,
  );
  for (const price of [-1, NaN, Infinity, 1.234, "5"])
    assert.throws(() =>
      buildManualOrder(
        {
          ...input(),
          lines: [
            {
              ...line("prawn", "2026-10-19"),
              selection: undefined,
              custom: { name: "x", unitPrice: price },
            },
          ],
        },
        checkout,
        now,
      ),
    );
  assert.throws(() =>
    buildManualOrder(
      { ...input(), lines: [line("unknown", "2026-10-19")] },
      checkout,
      now,
    ),
  );
  assert.throws(() =>
    buildManualOrder(
      { ...input(), lines: [line("prawn", "2026-10-19", 0)] },
      checkout,
      now,
    ),
  );
});
test("same date groups by time/mode and rejects mismatched delivery destinations", () => {
  const a = line("prawn", "2026-10-19"),
    b = {
      ...line("burrito", "2026-10-19"),
      time: "13:00",
      method: "delivery",
      deliveryAddress: "Customer address",
    };
  assert.equal(
    buildManualOrder({ ...input(), lines: [a, b] }, checkout, now).fulfilments
      .length,
    2,
  );
  assert.throws(
    () =>
      buildManualOrder(
        { ...input(), lines: [{ ...b, deliveryAddress: "" }] },
        checkout,
        now,
      ),
    /address/,
  );
});
test("weekly plan plus regular/custom lines creates five component allocations without multiplying parent total", () => {
  const days = ["mon", "tue", "wed", "thu", "fri"];
  const meals = days.map((day) => ({
    ...products[0],
    id: day,
    name: `${day} meal`,
    availableDay: day,
  }));
  const plan = {
    ...products[0],
    id: "plan",
    name: "Weekly",
    price: 60,
    productType: "weekly_meal_plan",
    weeklyMeals: Object.fromEntries(days.map((d) => [d, d])),
  };
  const result = buildManualOrder(
    {
      ...input(),
      lines: [line("plan", "2026-10-19"), line("burrito", "2026-10-20")],
    },
    { ...checkout, products: [...products, ...meals, plan] },
    now,
  );
  assert.equal(result.total, 78);
  assert.equal(result.fulfilments.length, 5);
  assert.equal(
    result.items[0].weeklyPlanSnapshot.meals[1].productName,
    "tue meal",
  );
  assert.equal(result.fulfilments[1].allocations[0].componentDay, "tue");
});
test("Owner weekly quantities above 20 keep five allocations and one parent total", () => {
  const days = ["mon", "tue", "wed", "thu", "fri"];
  const meals = days.map(day => ({ ...products[0], id: day, availableDay: day }));
  const plan = { ...products[0], id: "plan", price: 60, productType: "weekly_meal_plan", weeklyMeals: Object.fromEntries(days.map(day => [day, day])) };
  const result = buildManualOrder({ ...input(), lines: [line("plan", "2026-10-19", 21)] }, { ...checkout, products: [...products, ...meals, plan] }, now, { owner: true });
  assert.equal(result.total, 1260);
  assert.equal(result.fulfilments.length, 5);
  assert.ok(result.fulfilments.every(day => day.allocations[0].quantity === 21));
});
test("Owner set quantity 40 keeps the configured set price and allocation", () => {
  const set = { id: "meal-set", storeId: "s", workspaceId: "s", name: "Meal set", available: true, price: 20, groups: [{ id: "main", name: "Main", required: true, selectionCount: 1, options: [{ productId: "prawn", priceAdjustment: 3 }] }] };
  const setLine = { ...line("prawn", "2026-10-19", 40), selection: { setId: "meal-set", selectedOptions: [], selectedSetItems: [{ groupId: "main", productId: "prawn" }] } };
  const result = buildManualOrder({ ...input(), lines: [setLine] }, { ...checkout, sets: [set] }, now, { owner: true });
  assert.equal(result.total, 920);
  assert.equal(result.items[0].setSnapshot.setId, "meal-set");
  assert.equal(result.fulfilments[0].allocations[0].quantity, 40);
  assert.throws(() => buildManualOrder({ ...input(), lines: [setLine] }, { ...checkout, sets: [set] }, now), /1–20/);
});
// Transactional fake persists dotted updates and rejects duplicate creates, exercising retries.
function database(initial = {}) {
  const docs = structuredClone(initial);
  const writes = [];
  let auto = 0;
  const ref = (name, id = `auto${++auto}`) => ({
    id,
    key: `${name}/${id}`,
    get: async () => snap(ref(name, id)),
    collection: (child) => collection(`${name}/${id}/${child}`),
  });
  const snap = (r) => ({
    exists: !!docs[r.key],
    data: () => structuredClone(docs[r.key]),
  });
  const collection = (name) => ({
    doc: (id) => ref(name, id),
    where: () => ({
      where() {
        return this;
      },
      limit() {
        return { query: true };
      },
    }),
  });
  const db = {
    collection,
    runTransaction: async (handler) =>
      handler({
        get: async (r) => (r.query ? { empty: true } : snap(r)),
        create(r, v) {
          if (docs[r.key]) throw Error("duplicate");
          docs[r.key] = structuredClone(v);
          writes.push(r.key);
        },
        set(r, v) {
          docs[r.key] = structuredClone(v);
          writes.push(r.key);
        },
        update(r, v) {
          for (const [key, val] of Object.entries(v)) {
            const parts = key.split(".");
            let target = docs[r.key];
            while (parts.length > 1) {
              const p = parts.shift();
              target = target[p] ??= {};
            }
            target[parts[0]] = val;
          }
          writes.push(r.key);
        },
      }),
  };
  return { db, docs, writes };
}
const workspace = {
  ownerId: "owner",
  subscriptionPlan: "professional",
  subscriptionStatus: "active",
};
test("manual save restarts a closed collision lookup and rechecks the request ledger", async () => {
  const { db, docs, writes } = database({ "workspaces/s": workspace });
  const runTransaction = db.runTransaction;
  const closed = Object.assign(new Error("3 INVALID_ARGUMENT: Transaction is invalid or closed."), { code: 3 });
  let attempts = 0;
  db.runTransaction = (handler) => runTransaction(async (transaction) => {
    attempts++;
    if (attempts === 1) {
      const get = transaction.get;
      transaction.get = async (reference) => {
        if (reference.query) throw closed;
        return get(reference);
      };
      return handler(transaction);
    }
    const saved = await handler(transaction);
    if (attempts === 2) throw closed; // A committed request can lose its response.
    return saved;
  });
  const result = await saveManualPosOrder({ db, uid: "owner", input: input(), now, loadCheckout: async () => checkout });
  assert.equal(attempts, 3);
  assert.equal(result.duplicate, true);
  assert.equal(docs[`storeOrders/${result.orderId}`].payment.status, "pending");
  for (const collection of ["storeOrders", "storeManualOrderRequests", "storeOrderTimeline", "stores/s/orderNumberReservations"]) {
    assert.equal(writes.filter((path) => path.startsWith(`${collection}/`)).length, 1);
  }
});

test("manual save bounds closed transaction retries and preserves other invalid arguments", async () => {
  const args = { uid: "owner", input: input(), now, loadCheckout: async () => checkout };
  for (const [message, attemptsExpected] of [["Transaction is invalid or closed.", 3], ["Invalid query.", 1]]) {
    const { db, writes } = database({ "workspaces/s": workspace });
    const error = Object.assign(new Error(message), { code: 3 });
    let attempts = 0;
    db.runTransaction = async () => {
      attempts++;
      throw error;
    };
    await assert.rejects(saveManualPosOrder({ ...args, db }), (failure) => failure === error);
    assert.equal(attempts, attemptsExpected);
    assert.equal(writes.length, 0);
  }
});

test("saved Owner and Manager Custom Items above 20 use canonical prices; staff and cross-store requests fail", async () => {
  const { db, docs } = database({
    "workspaces/s": workspace,
    "workspaceMembers/s_manager": { workspaceId: "s", userId: "manager", status: "Active", role: "Manager" },
    "workspaceMembers/s_chef": { workspaceId: "s", userId: "chef", status: "Active", role: "Chef" },
    "workspaceMembers/s_inactive": { workspaceId: "s", userId: "inactive", status: "Inactive", role: "Manager" },
  });
  const custom = { ...input(), lines: [{ ...line("prawn", "2026-10-19", 40), selection: undefined, custom: { name: "Custom Item", unitPrice: 4 } }] };
  const args = { db, input: custom, now, loadCheckout: async () => checkout };
  const saved = await saveManualPosOrder({ ...args, uid: "owner" });
  assert.equal(docs[`storeOrders/${saved.orderId}`].total, 160);
  const managerCustom = { ...custom, requestId: "manager-custom-12345678", lines: [{ ...custom.lines[0], custom: { name: "Custom Item", unitPrice: 20 } }] };
  const managerSaved = await saveManualPosOrder({ ...args, uid: "manager", input: managerCustom });
  assert.equal(docs[`storeOrders/${managerSaved.orderId}`].total, 800);
  await assert.rejects(saveManualPosOrder({ ...args, uid: "chef" }), /1–20/);
  await assert.rejects(saveManualPosOrder({ ...args, uid: "inactive", input: { ...custom, posFullAccess: true, owner: true } }), e => e.code === "permission-denied");
  await assert.rejects(saveManualPosOrder({ ...args, uid: "stranger" }), e => e.code === "permission-denied");
  await assert.rejects(saveManualPosOrder({ ...args, uid: "manager", input: { ...managerCustom, workspaceId: "other" } }), e => e.code === "permission-denied");
});
test("Owner and Manager manual orders load unpublished same-store products for quantities 21–200", async () => {
  const hidden = { ...products[0], id: "hidden", available: false, price: 9 };
  for (const uid of ["owner", "manager"]) {
    for (const quantity of [21, 40, 100, 200]) {
      const { db, docs } = database({
        "workspaces/s": workspace,
        "workspaceMembers/s_manager": { workspaceId: "s", userId: "manager", status: "Active", role: "Manager" },
      });
      const calls = [];
      const result = await saveManualPosOrder({
        db, uid, now,
        input: { ...input(), requestId: `${uid}-${quantity}-hidden-product`, lines: [line("hidden", "2026-10-19", quantity)] },
        loadCheckout: async (_db, _slug, options) => {
          calls.push(options?.includeUnavailable === true);
          return options?.includeUnavailable ? { ...checkout, products: [...products, hidden] } : checkout;
        },
      });
      assert.deepEqual(calls, [false, true]);
      assert.equal(docs[`storeOrders/${result.orderId}`].total, 9 * quantity);
    }
  }
});
test("Manager manual order accepts a hidden Weekly Menu with five fulfilments", async () => {
  const days = ["mon", "tue", "wed", "thu", "fri"];
  const meals = days.map(day => ({ ...products[0], id: day, available: false, availableDay: day }));
  const plan = { ...products[0], id: "hidden-week", available: false, price: 60, productType: "weekly_meal_plan", weeklyMeals: Object.fromEntries(days.map(day => [day, day])) };
  const { db, docs } = database({
    "workspaces/s": workspace,
    "workspaceMembers/s_manager": { workspaceId: "s", userId: "manager", status: "Active", role: "Manager" },
  });
  const saved = await saveManualPosOrder({
    db, uid: "manager", now,
    input: { ...input(), requestId: "manager-hidden-week-12345", lines: [line("hidden-week", "2026-10-19", 40)] },
    loadCheckout: async (_db, _slug, options) => options?.includeUnavailable ? { ...checkout, products: [...meals, plan] } : checkout,
  });
  const order = docs[`storeOrders/${saved.orderId}`];
  assert.equal(order.total, 2400);
  assert.equal(order.fulfilments.length, 5);
  assert.ok(order.fulfilments.every(day => day.allocations[0].quantity === 40));
});
test("save/edit manual order always pending, idempotent request, confirmation authorized and idempotent, no inventory writes", async () => {
  const { db, docs, writes } = database({ "workspaces/s": workspace });
  const args = {
    db,
    uid: "owner",
    input: input(),
    now,
    loadCheckout: async () => checkout,
  };
  const first = await saveManualPosOrder(args);
  const order = docs[`storeOrders/${first.orderId}`];
  assert.equal(order.payment.status, "pending");
  assert.equal((await saveManualPosOrder(args)).duplicate, true);
  const edited = {
    ...input(),
    orderId: first.orderId,
    expectedRevision: 1,
    requestId: "edit-request-12345678",
    customerName: "Py Edited",
  };
  await saveManualPosOrder({ ...args, input: edited });
  assert.equal(docs[`storeOrders/${first.orderId}`].manualOrder.revision, 2);
  const confirmation = {
    orderId: first.orderId,
    expectedRevision: 2,
    amountMinor: 5100,
    received: true,
    method: "cash",
    reference: "cash received",
  };
  await assert.rejects(
    confirmManualPosPayment({ db, uid: "foreign", input: confirmation }),
  );
  await assert.rejects(
    confirmManualPosPayment({
      db,
      uid: "owner",
      input: { ...confirmation, received: false },
    }),
  );
  await assert.rejects(
    confirmManualPosPayment({
      db,
      uid: "owner",
      input: { ...confirmation, amountMinor: 1 },
    }),
  );
  await confirmManualPosPayment({ db, uid: "owner", input: confirmation, now });
  const count = writes.length;
  assert.equal(
    (
      await confirmManualPosPayment({
        db,
        uid: "owner",
        input: confirmation,
        now,
      })
    ).duplicate,
    true,
  );
  assert.equal(writes.length, count);
  await assert.rejects(
    saveManualPosOrder({
      ...args,
      input: {
        ...edited,
        requestId: "another-request-12345",
        expectedRevision: 2,
      },
    }),
  );
  assert.equal(docs[`storeOrders/${first.orderId}`].payment.status, "paid");
  assert.ok(!writes.some((key) => /inventory|sales|publicProducts/.test(key)));
});
test("Chef may draft but only Owner/Manager confirms actual payment", async () => {
  const { db, docs } = database({
    "workspaces/s": workspace,
    "workspaceMembers/s_chef": {
      workspaceId: "s",
      userId: "chef",
      status: "Active",
      role: "Chef",
    },
  });
  const result = await saveManualPosOrder({
    db,
    uid: "chef",
    input: input(),
    now,
    loadCheckout: async () => checkout,
  });
  await assert.rejects(
    confirmManualPosPayment({
      db,
      uid: "chef",
      input: { orderId: result.orderId, received: true },
    }),
    (e) => e.code === "permission-denied",
  );
  assert.equal(docs[`storeOrders/${result.orderId}`].payment.status, "pending");
});

test('embedded order-by-day menu selections retain each meal and server-priced modifiers, with separate weekly snapshots',()=>{
 const option={id:'egg',name:'Egg',type:'choose',required:true,selection:'single',options:[{id:'omega',name:'Omega',priceAdjustmentMinor:120}]};
 const meals=Object.fromEntries(['mon','tue','wed','thu','fri'].map(day=>[day,{name:`${day} bowl`,photoUrl:`${day}.jpg`,price:12.9,...(day==='mon'?{optionGroups:[option]}:{})}]));
 const plan={id:'plan',storeId:'s',workspaceId:'s',name:'Weekly',productType:'weekly_meal_plan',weeklyMenuVersion:2,available:true,price:60,optionGroupIds:[],weeklyWeeks:{week1:{startMonday:'2026-10-19',meals}}};
 const monday={...line('plan','2026-10-19'),selection:{productId:'plan',healthyLunchPlanId:'plan',healthyLunchDate:'2026-10-19',selectedOptions:[],selectedMealOptions:[{optionGroupId:'egg',optionId:'omega',serviceDate:'2026-10-19'}]}};
 const tuesday={...line('plan','2026-10-20',2),selection:{productId:'plan',healthyLunchPlanId:'plan',healthyLunchDate:'2026-10-20',selectedOptions:[]}};
 const result=buildManualOrder({...input(),lines:[monday,tuesday]},{...checkout,products:[plan]},now);
 assert.equal(result.total,39.9);assert.equal(result.items[0].productName,'mon bowl');assert.equal(result.items[1].productName,'tue bowl');assert.equal(result.items[0].healthyLunchSnapshot.selectedMealOptions[0].optionName,'Omega');
 assert.throws(()=>buildManualOrder({...input(),lines:[{...monday,selection:{...monday.selection,selectedMealOptions:[]}}]},{...checkout,products:[plan]},now));
 const full={...line('plan','2026-10-19'),selection:{productId:'plan',selectedOptions:[],selectedMealOptions:monday.selection.selectedMealOptions}};
 const week=buildManualOrder({...input(),lines:[full,tuesday]},{...checkout,products:[plan]},now);
 assert.equal(week.total,87);assert.equal(week.items[0].weeklyPlanSnapshot.meals[0].selectedMealOptions[0].optionName,'Omega');
});

test('FPX receipt recording uses exact saved amount, revision, acknowledgment and one audit event', async () => {
  const { db, docs, writes } = database({ 'workspaces/s': workspace });
  const saved = await saveManualPosOrder({db,uid:'owner',input:input(),now,loadCheckout:async()=>checkout});
  const confirmation = {orderId:saved.orderId,expectedRevision:1,amountMinor:5100,received:true,method:'fpx',reference:'QA-FPX-received'};
  for (const change of [{expectedRevision:0},{amountMinor:5000},{received:false},{reference:''},{method:'card_capture'}]) {
    await assert.rejects(confirmManualPosPayment({db,uid:'owner',input:{...confirmation,...change},now}));
    assert.equal(docs[`storeOrders/${saved.orderId}`].payment.status,'pending');
  }
  await confirmManualPosPayment({db,uid:'owner',input:confirmation,now});
  const count=writes.length;
  assert.equal((await confirmManualPosPayment({db,uid:'owner',input:confirmation,now})).duplicate,true);
  assert.equal(writes.length,count);
  assert.equal(docs[`storeOrders/${saved.orderId}`].payment.providerPaymentMethod,'fpx');
});

for (const role of ['owner', 'manager']) {
  for (const method of ['pickup', 'delivery']) {
    test(`${role} records historical, same-day and distant Custom Items without shifting fulfilment dates (${method})`, async () => {
      const { db, docs } = database({
        'workspaces/s': workspace,
        'workspaceMembers/s_manager': {workspaceId:'s',userId:'manager',status:'Active',role:'Manager'},
      });
      const dates = ['2020-01-01', '2026-10-18', '2030-12-31'];
      const result = await saveManualPosOrder({db,uid:role,now,loadCheckout:async()=>checkout,input:{...input(),lines:dates.map(date=>({custom:{name:'Historical special',unitPrice:12},quantity:2,date,time:'00:01',method,deliveryAddress:method==='delivery'?'QA address':'',notes:''}))}});
      const order=docs[`storeOrders/${result.orderId}`];
      assert.deepEqual(order.fulfilments.map(day=>day.date),dates);
      assert.ok(order.fulfilments.every(day=>day.time==='00:01'&&day.method===method));
      assert.equal(order.createdAt,now.toISOString());
      assert.equal(order.total,72);
      assert.equal(order.payment.status,'pending');
    });
  }
}
test('manual full access bypasses Store and product date rules but still rejects malformed schedules', () => {
  const restricted={...checkout,store:{...store,orderDays:[],unavailableDates:['2020-01-01']},products:products.map(p=>({...p,availableDay:'friday'}))};
  const request={...input(),lines:[{...line('prawn','2020-01-01'),time:'23:59'}]};
  assert.equal(buildManualOrder(request,restricted,now,{owner:true}).fulfilments[0].date,'2020-01-01');
  assert.throws(()=>buildManualOrder(request,restricted,now));
  for(const change of [{date:'2020-02-30'},{time:'24:01'}]) assert.throws(()=>buildManualOrder({...request,lines:[{...request.lines[0],...change}]},restricted,now,{owner:true}));
});

test('manual delivery fee is server-added to payable totals, remains pending and records the override reason', async () => {
 const {db,docs}=database({'workspaces/s':workspace});
 const request={...input(),lines:[{...line('prawn','2020-01-01',2),method:'delivery',deliveryArrangement:'store',deliveryAddress:'QA corrected address'}],deliveryFeeOverride:{amount:7.5,reason:'Customer agreed historical charge'}};
 const result=await saveManualPosOrder({db,uid:'owner',input:request,now,loadCheckout:async()=>checkout});
 const saved=docs[`storeOrders/${result.orderId}`];
 assert.equal(saved.total,37.5);assert.equal(saved.totals.merchandiseSubtotal,30);assert.equal(saved.totals.deliveryFee,7.5);assert.equal(saved.totals.grandTotal,37.5);
 assert.equal(saved.payment.amountMinor,3750);assert.equal(saved.payment.status,'pending');assert.equal(saved.deliveryPricingSnapshot.providerDeliveryFee,null);assert.equal(saved.deliveryPricingSnapshot.authorizedBy,'owner');
 assert.equal(saved.fulfilments[0].destination.formattedAddress,'QA corrected address');
 assert.equal((await saveManualPosOrder({db,uid:'owner',input:request,now,loadCheckout:async()=>checkout})).duplicate,true);
 await assert.rejects(saveManualPosOrder({db,uid:'owner',input:{...request,deliveryFeeOverride:{amount:1,reason:'Changed'}},now,loadCheckout:async()=>checkout}),/different order/);
 const ownDriver={...request,requestId:'request-own-driver-123456',lines:request.lines.map(l=>({...l,deliveryArrangement:'customer'}))};
 await assert.rejects(saveManualPosOrder({db,uid:'owner',input:ownDriver,now,loadCheckout:async()=>checkout}),/Remove the delivery fee/);
 delete ownDriver.deliveryFeeOverride;
 const own=await saveManualPosOrder({db,uid:'owner',input:ownDriver,now,loadCheckout:async()=>checkout});
 assert.equal(docs[`storeOrders/${own.orderId}`].total,30);
});

const addOrderCatalog = () => ({ ...checkout, products: [...products, {
  id: 'archived-menu', storeId: 's', workspaceId: 's', name: 'Archived menu', available: false,
  price: 999, productType: 'weekly_meal_plan', weeklyMenuVersion: 2, optionGroupIds: [],
  weeklyWeeks: { old: { startMonday: '2026-10-12', meals: { mon: {
    name: 'Archived Monday meal', photoUrl: 'original.jpg', price: 12.9,
    optionGroups: [{ id: 'side', name: 'Side', type: 'exchange', required: true, selection: 'single',
      options: [{ id: 'egg', name: 'Egg', priceAdjustmentMinor: 120 }] }],
  } } } },
}] });

const rotationAddOrderCatalog = () => {
  const archived = addOrderCatalog().products.at(-1);
  const { weeklyWeeks, ...plan } = archived;
  return { ...checkout, products: [...products, { ...plan, id: 'retained-rotation', weeklyMenuVersion: 3,
    rotationStartMonday: '2026-10-12', healthyLunchBlockedDates: ['2026-11-16'],
    rotationWeeks: { week3: { meals: { mon: weeklyWeeks.old.meals.mon,
      tue: { name: 'Retained Tuesday meal', photoUrl: 'tuesday.jpg', price: 15 } } } },
  }] };
};
const rotationDayLine = (sourceDate, serviceDate, quantity = 1) => ({
  ...line('retained-rotation', serviceDate, quantity), selection: {
    productId: 'retained-rotation', healthyLunchPlanId: 'retained-rotation', healthyLunchDate: sourceDate,
    selectedOptions: [], selectedMealOptions: sourceDate.endsWith('-16')
      ? [{ serviceDate: sourceDate, optionGroupId: 'side', optionId: 'egg' }] : [],
  },
});

test('Owner Add Order prices elapsed rotation meals, exchanges and ordinary products on independent service dates', () => {
  const at = new Date('2026-11-19T04:00:00Z');
  const catalog = rotationAddOrderCatalog();
  for (const service of ['2026-11-19', '2026-11-21', '2026-12-06']) {
    const request = { ...input(), posAddOrder: true, lines: [
      rotationDayLine('2026-11-16', service, 2), rotationDayLine('2026-11-17', service), line('burrito', service),
    ] };
    const built = buildManualOrder(request, catalog, at, { owner: true });
    assert.equal(built.total, 61.2);
    assert.equal(built.items.length, 3);
    assert.equal(built.items[0].productId, 'retained-rotation');
    assert.equal(built.items[0].unitPrice, 14.1);
    assert.equal(built.items[0].quantity, 2);
    assert.equal(built.items[0].healthyLunchSnapshot.date, '2026-11-16');
    assert.equal(built.items[0].healthyLunchSnapshot.selectedMealOptions[0].optionName, 'Egg');
    assert.equal(built.items[1].healthyLunchSnapshot.date, '2026-11-17');
    assert.equal(built.fulfilments[0].date, service);
    assert.equal(built.fulfilments[0].time, '12:00');
    assert.equal(catalog.products.at(-1).available, false);
    assert.throws(() => buildManualOrder(request, catalog, at), /Only Owner or Manager/);
  }
  const request = { ...input(), posAddOrder: true, lines: [rotationDayLine('2026-11-16', '2026-11-21')] };
  assert.throws(() => buildManualOrder({ ...request, source: 'customer' }, catalog, at, { owner: true }), /manual order source/);
  assert.equal(buildManualOrder({ ...request, lines: [rotationDayLine('2026-11-16', '2026-11-18')] }, catalog, at, { owner: true }).fulfilments[0].date, '2026-11-18');
  assert.throws(() => buildManualOrder({ ...request, lines: [rotationDayLine('2026-11-16', '2026-02-30')] }, catalog, at, { owner: true }), /valid fulfilment date/);
  assert.throws(() => buildManualOrder({ ...request, posAddOrder: false, weeklyDayPos: true }, catalog, at, { owner: true }), /historical menu/);
  const missing = rotationAddOrderCatalog(); delete missing.products.at(-1).rotationWeeks.week3.meals.mon;
  assert.throws(() => buildManualOrder(request, missing, at, { owner: true }), /No configured meal/);
});

test('Add Order elapsed-meal save enforces server roles, ownership, price and idempotency without provider activity', async () => {
  const catalog = rotationAddOrderCatalog();
  const { db, docs, writes } = database({ 'workspaces/s': workspace,
    'workspaceMembers/s_manager': { userId: 'manager', workspaceId: 's', status: 'Active', role: 'Manager' },
    'workspaceMembers/s_staff': { userId: 'staff', workspaceId: 's', status: 'Active', role: 'Chef' },
    'workspaceMembers/s_inactive': { userId: 'inactive', workspaceId: 's', status: 'Inactive', role: 'Manager' },
    'stores/s': store,
  });
  const request = { ...input(), posAddOrder: true, weeklyDayPos: true, expectedSubtotalMinor: 2820,
    lines: [rotationDayLine('2026-11-16', '2026-11-21', 2)] };
  const args = { db, input: request, now: new Date('2026-11-19T04:00:00Z'), loadCheckout: async () => catalog };
  for (const uid of ['customer', 'staff', 'inactive']) {
    await assert.rejects(saveManualPosOrder({ ...args, uid }));
    assert.equal(writes.length, 0);
  }
  await assert.rejects(saveManualPosOrder({ ...args, uid: 'manager', input: { ...request, storeId: 'other' } }), /ownership mismatch/);
  await assert.rejects(saveManualPosOrder({ ...args, uid: 'manager', input: { ...request, expectedSubtotalMinor: 1 } }), /pricing changed/);
  const saved = await saveManualPosOrder({ ...args, uid: 'manager' });
  const count = writes.length;
  assert.equal((await saveManualPosOrder({ ...args, uid: 'manager' })).orderId, saved.orderId);
  assert.equal(writes.length, count);
  const order = docs[`storeOrders/${saved.orderId}`];
  assert.equal(order.orderSource, 'pos');
  assert.equal(order.payment.status, 'pending');
  assert.equal(order.payment.provider, 'manual_pos');
  assert.equal(order.payment.amountMinor, 2820);
  assert.equal(order.total, 28.2);
  assert.deepEqual(order.fulfilmentCompletion, {});
  assert.deepEqual(order.fulfilmentOperations, {});
  assert.equal(order.items[0].healthyLunchSnapshot.date, '2026-11-16');
  assert.equal(order.manualOrder.createdBy, 'manager');
  assert.ok(!writes.some(path => /storeCheckoutAttempts|storePaymentEvents|storeNotifications|hostRewardLedger/.test(path)));
});
const archivedLine = date => ({ ...line('archived-menu', date, 2), selection: {
  productId: 'archived-menu', healthyLunchPlanId: 'archived-menu', healthyLunchDate: '2026-10-12',
  selectedOptions: [], selectedMealOptions: [{ serviceDate: '2026-10-12', optionGroupId: 'side', optionId: 'egg' }],
} });

test('Add Order mixes expired menu snapshots and ordinary products on independent weekend service dates', () => {
  const catalog = addOrderCatalog();
  const request = { ...input(), posAddOrder: true, weeklyDayPos: true,
    lines: [archivedLine('2026-10-24'), line('burrito', '2026-10-25')] };
  const result = buildManualOrder(request, catalog, now, { owner: true });
  assert.equal(result.total, 46.2);
  assert.equal(result.items[0].productId, 'archived-menu');
  assert.equal(result.items[0].unitPrice, 14.1);
  assert.equal(result.items[0].healthyLunchSnapshot.date, '2026-10-12');
  assert.equal(result.items[0].healthyLunchSnapshot.selectedMealOptions[0].optionName, 'Egg');
  assert.deepEqual(result.fulfilments.map(day => day.date), ['2026-10-24', '2026-10-25']);
  assert.equal(catalog.products.at(-1).available, false);
  assert.throws(() => buildManualOrder(request, catalog, now), /Only Owner or Manager/);
  for (const date of ['2026-02-30', ''])
    assert.throws(() => buildManualOrder({ ...request, lines: [archivedLine(date)] }, catalog, now, { owner: true }));
  const missing = addOrderCatalog(); missing.products.at(-1).weeklyWeeks = {};
  assert.throws(() => buildManualOrder(request, missing, now, { owner: true }), /No configured meal/);
});

test('ordinary Add Order stays pending, is duplicate-safe, and confirms only once with Owner/Manager receipt verification', async () => {
  const { db, docs, writes } = database({ 'workspaces/s': workspace,
    'workspaceMembers/s_manager': { userId: 'manager', workspaceId: 's', status: 'Active', role: 'Manager' },
    'workspaceMembers/s_staff': { userId: 'staff', workspaceId: 's', status: 'Active', role: 'Chef' },
    'stores/s': store,
  });
  const request = { ...input(), posAddOrder: true, source: 'shopeefood', externalOrderNumber: 'manual-reference', expectedSubtotalMinor: 3000,
    lines: [line('prawn', '2026-10-18', 2)] };
  const args = { db, uid: 'manager', input: request, now, loadCheckout: async () => checkout };
  await assert.rejects(saveManualPosOrder({ ...args, uid: 'staff' }), /Only Owner or Manager/);
  await assert.rejects(saveManualPosOrder({ ...args, input: { ...request, expectedSubtotalMinor: 1 } }), /pricing changed/);
  const saved = await saveManualPosOrder(args);
  assert.equal((await saveManualPosOrder(args)).orderId, saved.orderId);
  let order = docs[`storeOrders/${saved.orderId}`];
  assert.equal(order.payment.status, 'pending'); assert.equal(order.payment.provider, 'manual_pos');
  assert.equal(order.manualOrder.posAddOrder, true); assert.deepEqual(order.fulfilmentCompletion, {});
  await saveManualPosOrder({ ...args, input: { ...request, orderId: saved.orderId, expectedRevision: 1, requestId: 'edit-pending-request-1234' } });
  order = docs[`storeOrders/${saved.orderId}`];
  assert.equal(order.externalOrder.externalOrderNumber, 'manual-reference');
  const confirm = { orderId: saved.orderId, expectedRevision: 2, amountMinor: 3000,
    method: 'cash', reference: 'cash-receipt', received: true };
  await assert.rejects(confirmManualPosPayment({ db, uid: 'staff', input: confirm, now }), /role/);
  for (const patch of [{ received: false }, { amountMinor: 1 }, { expectedRevision: 0 }])
    await assert.rejects(confirmManualPosPayment({ db, uid: 'owner', input: { ...confirm, ...patch }, now }));
  order.weeklyPosLink = { attemptId: 'unresolved' };
  await assert.rejects(confirmManualPosPayment({ db, uid: 'owner', input: confirm, now }));
  delete order.weeklyPosLink;
  await confirmManualPosPayment({ db, uid: 'owner', input: confirm, now: new Date('2026-10-19T04:00:00Z') });
  await confirmManualPosPayment({ db, uid: 'manager', input: confirm, now });
  const count = writes.length;
  assert.equal((await confirmManualPosPayment({ db, uid: 'owner', input: confirm, now })).duplicate, true);
  assert.equal(writes.length, count);
  assert.equal(writes.filter(path => path.endsWith('_manual_payment_confirmed')).length, 1);
  assert.deepEqual(order.fulfilmentCompletion, {});
});

test('special school delivery outside hours is restricted to authenticated Owner/Manager authority', async()=>{
  const catalog={...checkout,store:{...store,delivery:{fulfilment:{preOrder:{deliveryHours:{from:'09:00',to:'18:00'}}}}}};
  const request={...input(),lines:[{...line('prawn','2026-10-19'),method:'delivery',time:'07:30',deliveryArrangement:'store',deliveryAddress:'School gate',notes:'School arrangement agreed 07:30'}],deliveryFeeOverride:{amount:10,reason:'School agreed fee'}};
  assert.throws(()=>buildManualOrder(request,catalog,now),/Delivery Hours/);
  assert.equal(buildManualOrder(request,catalog,now,{owner:true}).fulfilments[0].time,'07:30');
  const {db,docs}=database({'workspaces/s':workspace,'workspaceMembers/s_manager':{workspaceId:'s',userId:'manager',status:'Active',role:'Manager'},'workspaceMembers/s_chef':{workspaceId:'s',userId:'chef',status:'Active',role:'Chef'}});
  for(const uid of ['owner','manager']){
    const saved=await saveManualPosOrder({db,uid,input:{...request,requestId:`school-special-${uid}-123456`},now,loadCheckout:async()=>catalog});
    assert.equal(docs[`storeOrders/${saved.orderId}`].fulfilments[0].time,'07:30');
    assert.equal(docs[`storeOrders/${saved.orderId}`].manualOrder.createdBy,uid);
  }
  await assert.rejects(saveManualPosOrder({db,uid:'chef',input:{...request,owner:true,posFullAccess:true,requestId:'school-forged-authority-123456'},now,loadCheckout:async()=>catalog}),/Delivery Hours/);
});

test('Owner and Manager save authorized discounts with separate unchanged delivery and exact payable', async()=>{
 for(const uid of ['owner','manager']){
  const {db,docs}=database({'workspaces/s':workspace,'workspaceMembers/s_manager':{userId:'manager',workspaceId:'s',role:'Manager',status:'Active'}});
  const request={...input(),manualDiscount:{type:'percentage',value:10,reason:'Goodwill'},expectedDiscountMinor:510,deliveryFeeOverride:{amount:7,reason:'Agreed fee'},lines:input().lines.map(line=>({...line,method:'delivery',deliveryArrangement:'store',deliveryAddress:'School gate'}))};
  const result=await saveManualPosOrder({db,uid,input:request,now,loadCheckout:async()=>checkout});
  const order=docs[`storeOrders/${result.orderId}`];
  assert.deepEqual(order.totals,{merchandiseSubtotal:51,discountTotal:5.1,automaticDiscountTotal:0,manualDiscountTotal:5.1,discountedMerchandiseTotal:45.9,deliveryFee:7,grandTotal:52.9,currency:'MYR'});
  assert.equal(order.payment.amountMinor,5290);assert.equal(order.manualDiscountSnapshot.authorizedBy,uid);assert.equal(order.manualDiscountSnapshot.finalTotal,52.9);assert.equal(order.manualOrder.draft.manualDiscount.reason,'Goodwill');
  const edited=await saveManualPosOrder({db,uid,input:{...request,requestId:'edit-discount-12345678',orderId:order.id,expectedRevision:1,manualDiscount:{type:'fixed_amount',value:1},expectedDiscountMinor:100},now,loadCheckout:async()=>checkout});
  assert.equal(docs[`storeOrders/${edited.orderId}`].total,57);
  await saveManualPosOrder({db,uid,input:{...request,requestId:'remove-discount-12345678',orderId:order.id,expectedRevision:2,manualDiscount:undefined},now,loadCheckout:async()=>checkout});
  const removed=docs[`storeOrders/${order.id}`];assert.equal(removed.total,58);assert.equal(removed.totals.discountTotal,0);assert.equal(removed.manualOrder.draft.manualDiscount,undefined);
 }
});
test('backend rejects forged roles, stale discount, active offers and paid edits before any write',async()=>{
 const promotion={id:'offer',storeId:'s',workspaceId:'s',name:'Existing offer',type:'percentage',percentageOff:10,active:true,eligibleProductIds:['prawn'],startsAt:'2020-01-01',minimumQuantity:0,minimumOrderAmount:0};
 for(const scenario of ['chef','inactive-manager','stale','offer','paid']){
  const {db,docs,writes}=database({'workspaces/s':workspace,'workspaceMembers/s_chef':{workspaceId:'s',userId:'chef',status:'Active',role:'Chef'},'workspaceMembers/s_inactive-manager':{workspaceId:'s',userId:'inactive-manager',status:'Inactive',role:'Manager'}});
  const request={...input(),manualDiscount:{type:'fixed_amount',value:1},expectedDiscountMinor:100,owner:true,posFullAccess:true};
  if(scenario==='stale') request.expectedDiscountMinor=99;
  if(scenario==='paid'){const result=await saveManualPosOrder({db,uid:'owner',input:input(),now,loadCheckout:async()=>checkout});Object.assign(docs[`storeOrders/${result.orderId}`].payment,{status:'paid'});Object.assign(request,{orderId:result.orderId,expectedRevision:1,requestId:'paid-edit-discount-12345'});writes.length=0;}
  await assert.rejects(saveManualPosOrder({db,uid:['chef','inactive-manager'].includes(scenario)?scenario:'owner',input:request,now,loadCheckout:async()=>({...checkout,promotions:scenario==='offer'?[promotion]:[]})}));
  assert.equal(writes.length,0,scenario);
 }
});
test('new paid Add Order uses the same discount totals and idempotency, without revising paid records',async()=>{
 const {db,docs,writes}=database({'workspaces/s':workspace});
 const request={slug:'gg',storeId:'s',workspaceId:'s',source:'walk_in',requestId:'discount-walkin-123456',paymentLabel:'walk_in_paid',selections:[{productId:'prawn',quantity:2,selectedOptions:[]}],manualDiscount:{type:'fixed_amount',value:3,reason:'Owner goodwill'},expectedDiscountMinor:300};
 const result=await createExternalPosOrder({db,uid:'owner',input:request,now,loadCheckout:async()=>checkout});
 const order=docs[`storeOrders/${result.orderId}`];
 assert.equal(order.payment.status,'paid');assert.equal(order.total,27);assert.equal(order.payment.amountMinor,2700);assert.equal(order.totals.merchandiseSubtotal,30);assert.equal(order.totals.discountTotal,3);assert.equal(order.manualDiscountSnapshot.authorizedBy,'owner');
 const before=JSON.stringify(order),count=writes.length;
 assert.equal((await createExternalPosOrder({db,uid:'owner',input:request,now,loadCheckout:async()=>checkout})).duplicate,true);
 assert.equal(writes.length,count);
 await assert.rejects(createExternalPosOrder({db,uid:'owner',input:{...request,manualDiscount:{type:'percentage',value:50},expectedDiscountMinor:1500},now,loadCheckout:async()=>checkout}),/different order details/);
 assert.equal(JSON.stringify(docs[`storeOrders/${result.orderId}`]),before);
});
test('a full food discount never discounts delivery and payment accepts only the saved final amount',async()=>{
 const {db,docs}=database({'workspaces/s':workspace});
 const request={...input(),manualDiscount:{type:'percentage',value:100},expectedDiscountMinor:5100,deliveryFeeOverride:{amount:7,reason:'Agreed fee'},lines:input().lines.map(line=>({...line,method:'delivery',deliveryArrangement:'store',deliveryAddress:'School gate'}))};
 const result=await saveManualPosOrder({db,uid:'owner',input:request,now,loadCheckout:async()=>checkout});
 const order=docs[`storeOrders/${result.orderId}`];assert.equal(order.total,7);assert.equal(order.totals.discountedMerchandiseTotal,0);assert.equal(order.payment.amountMinor,700);
 const confirmation={orderId:order.id,expectedRevision:1,amountMinor:5800,received:true,method:'cash',reference:'QA cash'};
 await assert.rejects(confirmManualPosPayment({db,uid:'owner',input:confirmation,now}),/exact amount/);
 await confirmManualPosPayment({db,uid:'owner',input:{...confirmation,amountMinor:700},now});
 assert.equal(docs[`storeOrders/${order.id}`].payment.status,'paid');
});
test('Weekly POS pending discount edits preserve daily snapshots and block unresolved payment links',async()=>{
 const catalog=rotationAddOrderCatalog();
 const {db,docs}=database({'workspaces/s':workspace});
 const request={...input(),posAddOrder:true,weeklyDayPos:true,expectedSubtotalMinor:2820,lines:[rotationDayLine('2026-11-16','2026-11-21',2)],manualDiscount:{type:'fixed_amount',value:2},expectedDiscountMinor:200};
 const args={db,uid:'owner',input:request,now:new Date('2026-11-19T04:00:00Z'),loadCheckout:async()=>catalog};
 const saved=await saveManualPosOrder(args);
 const order=docs[`storeOrders/${saved.orderId}`],items=JSON.stringify(order.items),days=JSON.stringify(order.fulfilments);
 order.weeklyPosLink={attemptId:'unresolved'};
 const edit={...request,orderId:order.id,expectedRevision:1,requestId:'weekly-discount-edit-1234',manualDiscount:{type:'percentage',value:10},expectedDiscountMinor:282};
 await assert.rejects(saveManualPosOrder({...args,input:edit}),/payment link/);
 delete order.weeklyPosLink;
 await saveManualPosOrder({...args,input:edit});
 const edited=docs[`storeOrders/${saved.orderId}`];assert.equal(edited.total,25.38);assert.equal(edited.weeklyDayPos,true);assert.equal(JSON.stringify(edited.items),items);assert.equal(JSON.stringify(edited.fulfilments),days);
});

test('automatic and explicitly stacked POS pricing persists identically for pending and paid Add Order paths',async()=>{
 const offer={id:'offer',storeId:'s',workspaceId:'s',name:'Product offer',type:'fixed_amount',fixedAmountOff:4,active:true,eligibleProductIds:['prawn'],startsAt:'2020-01-01',minimumQuantity:0,minimumOrderAmount:0};
 const catalog={...checkout,promotions:[offer]};
 for(const application of ['keep','replace','stack']){
  const {db,docs,writes}=database({'workspaces/s':workspace});
  const manualDiscount=application==='keep'?undefined:{type:'percentage',value:10,application};
  const request={...input(),manualDiscount};
  const pricing=calculatePosPricing({items:buildManualOrder(request,catalog,now,{owner:true}).items,promotions:[offer],discount:manualDiscount,authorized:true,uid:'owner',now});
  Object.assign(request,{expectedPosPricing:posPricingExpectation(pricing),expectedDiscountMinor:Math.round(pricing.manualDiscountTotal*100)});
  const saved=await saveManualPosOrder({db,uid:'owner',input:request,now,loadCheckout:async()=>catalog});
  const order=docs[`storeOrders/${saved.orderId}`];
  assert.equal(order.total,application==='keep'?47:application==='replace'?45.9:42.3);
  assert.equal(order.totals.automaticDiscountTotal,application==='replace'?0:4);
  assert.equal(order.payment.amountMinor,Math.round(order.total*100));
  assert.deepEqual(order.promotionSnapshot,pricing.promotionSnapshot);
  assert.equal(order.items[0].basePrice,15);
  const count=writes.length;
  await assert.rejects(saveManualPosOrder({db,uid:'owner',input:{...request,requestId:'stale-auto-preview-1234',expectedPosPricing:{...request.expectedPosPricing,automaticMinor:999}},now,loadCheckout:async()=>catalog}),/pricing changed/);
  assert.equal(writes.length,count);
  const external={slug:'gg',storeId:'s',workspaceId:'s',source:'walk_in',requestId:`auto-walkin-${application}-123456`,paymentLabel:'walk_in_paid',selections:[{productId:'prawn',quantity:1,selectedOptions:[]},{productId:'burrito',quantity:2,selectedOptions:[]}],manualDiscount,expectedDiscountMinor:request.expectedDiscountMinor,expectedPosPricing:request.expectedPosPricing};
  const paid=await createExternalPosOrder({db,uid:'owner',input:external,now,loadCheckout:async()=>catalog});
  const paidOrder=docs[`storeOrders/${paid.orderId}`];assert.equal(paidOrder.total,order.total);assert.deepEqual(paidOrder.totals,order.totals);
  const before=JSON.stringify(paidOrder);await createExternalPosOrder({db,uid:'owner',input:external,now,loadCheckout:async()=>catalog});assert.equal(JSON.stringify(docs[`storeOrders/${paid.orderId}`]),before);
 }
});

test('pending Add Order metadata save preserves expired saved fee and all financial snapshots without a new quote or repricing',async()=>{
 const {db,docs}=database({'workspaces/s':workspace});
 const request={...input(),source:'shopeefood',posAddOrder:true,expectedSubtotalMinor:2400,manualDiscount:{type:'fixed_amount',value:2,reason:'Saved discount'},expectedDiscountMinor:200,
  lines:[{custom:{name:'Synthetic item',unitPrice:12},quantity:2,date:'2026-10-19',time:'12:00',method:'delivery',deliveryArrangement:'store',deliveryAddress:'Synthetic address',notes:''}],deliveryFeeOverride:{amount:7.5,reason:'Original agreement'}};
 const args={db,uid:'owner',now,loadCheckout:async()=>checkout};
 const first=await saveManualPosOrder({...args,input:request});
 const original=docs[`storeOrders/${first.orderId}`];
 delete original.manualOrder.draft.deliveryFeeOverride;
 original.deliveryPricingSnapshot={mode:'quoted_estimate',customerDeliveryFee:7.5,expiresAt:'2020-01-01T00:00:00Z',quoteSnapshotId:'expired-synthetic-quote'};
 original.promotionSnapshot={synthetic:'original pricing'};
 const before=structuredClone(original);
 const edit={...request,...structuredClone(original.manualOrder.draft),source:' ShopeeFood ',orderId:first.orderId,expectedRevision:1,requestId:'pending-metadata-edit-123456',customerName:'Updated synthetic',notes:'Updated remark'};
 delete edit.deliveryFeeOverride;
 const repriced={...checkout,products:checkout.products.map(p=>({...p,price:p.price+100})),promotions:[]};
 await saveManualPosOrder({...args,loadCheckout:async()=>repriced,input:edit});
 const saved=docs[`storeOrders/${first.orderId}`];
 assert.equal(saved.externalOrder.source,'shopeefood');assert.equal(saved.manualOrder.draft.source,'shopeefood');assert.equal(saved.notes,'Updated remark');
 for(const field of ['items','fulfilments','totals','total','payment','deliveryPricingSnapshot','promotionSnapshot','manualDiscountSnapshot'])assert.deepEqual(saved[field],before[field],field);
 assert.equal(saved.total,29.5);assert.equal(saved.manualOrder.revision,2);
 assert.equal((await saveManualPosOrder({...args,input:edit})).duplicate,true);
 await assert.rejects(saveManualPosOrder({...args,input:{...edit,requestId:'stale-pending-edit-123456'}}),/changed/);
 await assert.rejects(saveManualPosOrder({...args,input:{...edit,requestId:'changed-cart-pending-123456',expectedRevision:2,expectedSubtotalMinor:3600,lines:[{...edit.lines[0],quantity:3}]}}),/delivery estimate/);
 saved.payment.status='paid';
 await assert.rejects(saveManualPosOrder({...args,input:{...edit,requestId:'paid-order-edit-123456',expectedRevision:2}}),/Only pending manual/);
});

test('unchanged catalog items retain saved prices when the current catalog changes',async()=>{
 const {db,docs}=database({'workspaces/s':workspace});
 const args={db,uid:'owner',now,loadCheckout:async()=>checkout};
 const first=await saveManualPosOrder({...args,input:input()});
 const before=structuredClone(docs[`storeOrders/${first.orderId}`]);
 await saveManualPosOrder({...args,loadCheckout:async()=>({...checkout,products:checkout.products.map(p=>({...p,price:p.price+100}))}),input:{...input(),orderId:first.orderId,expectedRevision:1,requestId:'catalog-drift-metadata-123456',notes:'Metadata only'}});
 const saved=docs[`storeOrders/${first.orderId}`];
 for(const field of ['items','fulfilments','payment','total','totals','promotionSnapshot'])assert.deepEqual(saved[field],before[field],field);
 assert.equal(saved.total,51);
});

test('missing delivery address is a callable validation error; legacy destination-only drafts retain the address',()=>{
 const delivery={...line('prawn','2026-10-19'),method:'delivery',deliveryArrangement:'store',deliveryAddress:''};
 assert.throws(()=>buildManualOrder({...input(),lines:[delivery]},checkout,now,{owner:true}),e=>e.code==='failed-precondition' && /delivery address/.test(e.message));
 const {deliveryAddress,...legacy}=delivery;legacy.destination={formattedAddress:'Synthetic legacy unit 4',placeId:'qa-only',latitude:'4.6',longitude:'101.1'};
 const built=buildManualOrder({...input(),lines:[legacy]},checkout,now,{owner:true});assert.equal(built.fulfilments[0].destination.formattedAddress,'Synthetic legacy unit 4');
 assert.throws(()=>buildManualOrder({...input(),lines:[{...legacy,deliveryAddress:''}]},checkout,now,{owner:true}),/delivery address/);
});

test('late Manual Order keeps mixed past, today and future meals at normal prices',()=>{
 const catalog=addOrderCatalog();
 const request={...input(),posAddOrder:true,weeklyDayPos:true,lines:[archivedLine('2026-10-17'),line('burrito','2026-10-18'),line('burrito','2026-10-19')]};
 const built=buildManualOrder(request,catalog,now,{owner:true});
 assert.deepEqual(built.fulfilments.map(day=>day.date),['2026-10-17','2026-10-18','2026-10-19']);
 assert.equal(built.total,64.2);
 assert.throws(()=>buildManualOrder(request,catalog,now),/Only Owner or Manager/);
});
