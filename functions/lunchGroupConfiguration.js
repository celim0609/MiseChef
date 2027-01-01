// Shared configuration presentation and validation; all wall-clock inputs are Malaysia time.
export const malaysiaInput = (value) =>
  new Date(new Date(value).getTime() + 8 * 3600000).toISOString().slice(0, 16);
export const malaysiaInstant = (value) => {
  if (typeof value !== "string" || !value.trim())
    throw new Error("Choose a valid Malaysia date and time.");
  const text = value.trim();
  const calendar = text.slice(0, 10);
  const calendarTime = Date.parse(`${calendar}T00:00:00Z`);
  if (
    !Number.isFinite(calendarTime) ||
    new Date(calendarTime).toISOString().slice(0, 10) !== calendar
  )
    throw new Error("Choose a valid Malaysia date and time.");
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)
    ? `${text}:00+08:00`
    : text;
  if (!/(Z|[+-]\d{2}:\d{2})$/.test(iso) || !Number.isFinite(Date.parse(iso)))
    throw new Error("Choose a valid Malaysia date and time.");
  return new Date(iso).toISOString();
};
export const lunchDeadlines = ({
  cutoff,
  paymentDeadline,
  replacementCutoff,
}) => {
  const reservation = malaysiaInstant(cutoff);
  const payment = paymentDeadline
    ? malaysiaInstant(paymentDeadline)
    : new Date(Date.parse(reservation) + 2 * 3600000).toISOString();
  const replacement = replacementCutoff
    ? malaysiaInstant(replacementCutoff)
    : new Date(Date.parse(payment) + 2 * 3600000).toISOString();
  return {
    cutoff: reservation,
    paymentDeadline: payment,
    replacementCutoff: replacement,
  };
};
export const fixedFeeMinor = (text) => {
  if (typeof text !== "string" || !/^\d+(?:\.\d{1,2})?$/.test(text.trim()))
    throw new Error(
      "Enter a fixed delivery fee per day (RM). An empty fee is not zero.",
    );
  const [whole, fraction = ""] = text.trim().split(".");
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(amount))
    throw new Error("Enter a valid fixed delivery fee.");
  return amount;
};
// Existing reviewed main-meal allowlist plus available existing Healthy Lunch plans.
// Standalone drinks/sides never become eligible merely because they are available.
export const defaultLunchEligibility = (products, existing = {}) =>
  Object.fromEntries(
    products
      .filter(
        (p) =>
          p.available === true &&
          ((Number.isInteger(existing[p.id]) &&
            existing[p.id] >= 1 &&
            existing[p.id] <= 10) ||
            p.productType === "weekly_meal_plan"),
      )
      .map((p) => [p.id, existing[p.id] || 1]),
  );
