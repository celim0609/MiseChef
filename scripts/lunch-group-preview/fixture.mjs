import {
  getWeeklyDates,
  WEEKLY_DAYS,
} from "../../functions/storeWeeklyMealPlan.js";
export const fixtureStoreId = "lunch-fixture-store";
export const fixturePlaces = {
  office: {
    formattedAddress: "Synthetic Office Collection Point, Ipoh",
    latitude: 4.6413277,
    longitude: 101.1445881,
  },
  school: {
    formattedAddress: "Synthetic School Reception, Ipoh",
    latitude: 4.643,
    longitude: 101.146,
  },
  home: {
    formattedAddress: "Synthetic Home A, Ipoh",
    latitude: 4.644,
    longitude: 101.145,
  },
  far: {
    formattedAddress: "Outside-radius synthetic address",
    latitude: 4.7,
    longitude: 101.2,
  },
};
export const fixtureNow = () => new Date();
export const fixtureMonday = () => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7));
  return d.toISOString().slice(0, 10);
};
export const fixtureQr =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=";
const art = (label, color) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="${color}"/><circle cx="320" cy="180" r="110" fill="#fff8e7"/><ellipse cx="294" cy="175" rx="65" ry="53" fill="#dfb778"/><ellipse cx="367" cy="180" rx="29" ry="55" fill="#66814a"/><text x="320" y="346" text-anchor="middle" font-family="sans-serif" font-size="24" fill="#273f2b">${label}</text></svg>`)}`;
export const fixtureData = (monday = fixtureMonday()) => {
  const store = {
    id: fixtureStoreId,
    workspaceId: fixtureStoreId,
    slug: "lunch-preview",
    name: "MiseChef · Lunch Kitchen",
    country: "MY",
    currency: "MYR",
    logoUrl: "",
    coverImageUrl: "",
    description:
      "Fresh lunches, shared delivery. Synthetic local acceptance preview.",
    businessWhatsApp: "+601100000001",
    contactInformation: "",
    storeContact: {
      phone: "+601100000001",
      email: "preview@example.test",
      whatsapp: "+601100000001",
      facebook: "",
      instagram: "",
      tiktok: "",
      website: "",
    },
    businessHours: "Monday–Friday · Lunch",
    pickupEnabled: true,
    deliveryEnabled: false,
    pickupSessions: ["Lunch"],
    pickupTimeSlots: ["11:30", "12:00"],
    pickupTimeStart: "11:00",
    pickupTimeEnd: "13:00",
    pickupTimeIntervalMinutes: 30,
    pickupLocations: [
      {
        id: "kitchen",
        name: "Kitchen",
        address: "Synthetic kitchen, Ipoh",
        notes: "",
      },
    ],
    orderDays: [
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
      "sunday",
    ],
    earliestPickupDays: 0,
    maximumAdvanceDays: 30,
    unavailableDates: [],
    orderCutoffTime: "",
    paymentMethods: [
      {
        id: "duitnow_qr",
        enabled: true,
        qrCodeUrl: fixtureQr,
        instructions:
          "SYNTHETIC ONLY · No funds can be received by this preview. Upload a sample image to test merchant review.",
      },
    ],
    hostProgram: {
      enabled: false,
      rewardPercent: 0,
      minimumQualifyingSales: 0,
    },
    delivery: {
      enabled: false,
      provider: "lalamove",
      market: "MY",
      environment: "sandbox",
      serviceType: "MOTORCYCLE",
      pickup: {
        address: "Synthetic Kitchen, Ipoh",
        latitude: 4.635,
        longitude: 101.14,
      },
      fulfilment: { preOrder: { enabled: false } },
    },
    createdBy: "owner",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const base = {
    storeId: fixtureStoreId,
    workspaceId: fixtureStoreId,
    available: true,
    optionGroupIds: [],
    createdBy: "owner",
    createdAt: store.createdAt,
    updatedAt: store.updatedAt,
  };
  const optionGroups = [
    {
      id: "lunch-extras",
      storeId: fixtureStoreId,
      workspaceId: fixtureStoreId,
      name: "Lunch add-ons",
      required: false,
      selectionType: "multiple",
      minimumSelections: 0,
      maximumSelections: 5,
      available: true,
      options: [
        { id: "rice", name: "Extra rice", priceAdjustment: 1, available: true },
        { id: "egg", name: "Egg", priceAdjustment: 2, available: true },
        {
          id: "chicken",
          name: "Extra chicken",
          priceAdjustment: 4,
          available: true,
        },
      ],
    },
  ];
  const products = [
    {
      ...base,
      id: "lunch-chicken",
      name: "Herb chicken rice",
      description: "A complete main lunch with vegetables.",
      photoUrl: art("Herb chicken rice", "#e8ecdc"),
      price: 12.9,
      optionGroupIds: ["lunch-extras"],
    },
    {
      ...base,
      id: "lunch-veggie",
      name: "Garden lunch bowl",
      description: "A complete vegetarian lunch.",
      photoUrl: art("Garden lunch bowl", "#e5eedf"),
      price: 10.9,
    },
    {
      ...base,
      id: "drink",
      name: "Iced tea",
      description: "Ordinary Store item · excluded from Group Delivery.",
      photoUrl: art("Store only · iced tea", "#f2e4d0"),
      price: 3.5,
    },
    {
      ...base,
      id: "weekly-lunch",
      name: "Five-day Weekly Lunch",
      description:
        "Existing five-day package, with daily options and weekly discount.",
      photoUrl: art("Weekly Lunch · five days", "#f0e8cf"),
      price: 55,
      productType: "weekly_meal_plan",
      weeklyMenuVersion: 3,
      rotationStartMonday: monday,
      rotationCycleLength: 1,
      rotationWeeks: {
        week1: {
          discount: { type: "fixed_weekly_price", value: 55 },
          meals: Object.fromEntries(
            WEEKLY_DAYS.map((day, i) => [
              day,
              {
                name: [
                  "Monday herb chicken",
                  "Tuesday garden bowl",
                  "Wednesday ginger chicken",
                  "Thursday rice bowl",
                  "Friday roast chicken",
                ][i],
                price: 12.9,
                photoUrl: art(`${day.toUpperCase()} · Lunch`, "#e7ecdf"),
                optionGroups: [
                  {
                    id: "extras",
                    name: "Lunch additions",
                    type: "add_side",
                    selection: "multi",
                    required: false,
                    options: [
                      {
                        id: "egg",
                        name: "Extra egg",
                        priceAdjustmentMinor: 200,
                      },
                      {
                        id: "rice",
                        name: "Extra rice",
                        priceAdjustmentMinor: 100,
                      },
                    ],
                  },
                  {
                    id: "rice-exchange",
                    name: "Rice exchange",
                    type: "exchange",
                    selection: "single",
                    required: false,
                    options: [
                      {
                        id: "brown-rice",
                        name: "Brown rice instead of white rice",
                        priceAdjustmentMinor: 100,
                      },
                    ],
                  },
                ],
              },
            ]),
          ),
        },
      },
    },
  ];
  return { store, products, optionGroups, sets: [] };
};
export const fixtureConfig = (data, changes = {}) => ({
  name: "Office lunch · Same Address",
  mode: "same_address",
  duration: "day",
  dates: [fixtureMonday()],
  locationPlaceId: "office",
  locationUnit: "Reception",
  radiusKm: 2,
  window: { start: "11:30", end: "13:00" },
  cutoff: new Date(Date.now() + 2 * 3600000).toISOString(),
  paymentDeadline: new Date(Date.now() + 4 * 3600000).toISOString(),
  replacementCutoff: new Date(Date.now() + 6 * 3600000).toISOString(),
  capacity: 20,
  freeDelivery: { enabled: true, countBy: "meals", threshold: 10 },
  maxSubsidyMinor: 10000,
  fixedChargeMinor: null,
  eligibleProducts: {
    "lunch-chicken": 1,
    "lunch-veggie": 1,
    "weekly-lunch": 1,
  },
  ...changes,
});
export { fakeLunchProvider as fakeProvider } from "../../functions/lunchGroupFakeProvider.js";
export const seedFixture = async (db) => {
  const data = fixtureData();
  const batch = db.batch();
  batch.set(db.collection("workspaces").doc(fixtureStoreId), {
    ownerId: "owner",
    subscriptionPlan: "business",
    subscriptionStatus: "active",
  });
  batch.set(db.collection("stores").doc(fixtureStoreId), data.store);
  for (const product of data.products)
    batch.set(db.collection("storeProducts").doc(product.id), product);
  for (const option of data.optionGroups)
    batch.set(db.collection("storeOptionGroups").doc(option.id), option);
  batch.set(db.collection("groupDeliveryConfigs").doc(fixtureStoreId), {
    enabled: true,
    eligibleProducts: {
      "lunch-chicken": 1,
      "lunch-veggie": 1,
      "weekly-lunch": 1,
    },
  });
  await batch.commit();
  return data;
};
