// Read-only customer projection of purchased/reserved snapshots. Never consult the live catalogue.
const weekday = (date) =>
  ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][
    new Date(`${date}T00:00:00Z`).getUTCDay()
  ];
export const ownLunchOrderDetails = (member) => {
  const discounts = (member.items || []).flatMap((item) => {
    const amountMinor =
      Math.round((item.weeklyPriceSnapshot?.discountAmount || 0) * 100) *
      item.quantity;
    return amountMinor > 0
      ? [{ label: "Weekly Lunch discount", amountMinor }]
      : [];
  });
  return {
    notes: member.notes || "",
    pricing: {
      mealSubtotalMinor:
        member.mealMinor + discounts.reduce((sum, d) => sum + d.amountMinor, 0),
      discounts,
    },
    deliveryDays: Object.entries(member.days || {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, day]) => {
        const address = member.addresses?.[date];
        return {
          date,
          address: address
            ? {
                formattedAddress: address.formattedAddress,
                unit: address.unit || "",
              }
            : null,
          items: (day.allocations || []).flatMap((allocation) => {
            const item = member.items?.[allocation.itemIndex];
            if (!item) return [];
            const meal = item.weeklyPlanSnapshot?.meals?.find(
              (meal) => meal.day === weekday(date),
            );
            const daily =
              item.healthyLunchSnapshot ||
              item.mealOptionDays?.find((day) => day.serviceDate === date);
            const mealChoices =
              meal?.selectedMealOptions || daily?.selectedMealOptions || [];
            return [
              {
                name: meal?.productName || item.productName,
                photoUrl: meal?.photoUrl || item.photoUrl || "",
                quantity: allocation.quantity,
                options: [
                  ...(item.selectedOptions || []).map((option) => ({
                    label: option.groupName || "Option",
                    name: option.optionName,
                    quantity: option.quantity || 1,
                  })),
                  ...mealChoices
                    .filter(
                      (option) =>
                        !option.serviceDate || option.serviceDate === date,
                    )
                    .map((option) => ({
                      label:
                        option.optionGroupType === "exchange"
                          ? "Exchange"
                          : option.optionGroupType === "add_side"
                            ? "Add-on"
                            : option.optionGroupName || "Choice",
                      name: option.optionName,
                      quantity: 1,
                    })),
                ],
              },
            ];
          }),
        };
      }),
  };
};
// Invitation availability mirrors the existing join deadlines and available capacity, without changing it.
export const lunchParticipation = (group, days, now = new Date()) => ({
  accepting:
    group.status === "collecting" &&
    Date.parse(group.cutoff) > now.getTime() &&
    days.some((day) => day.slots > 0),
  replacements:
    group.status === "closed" &&
    Date.parse(group.replacementCutoff) > now.getTime() &&
    days.some((day) => day.slots > 0),
  permanentlyClosed:
    group.status === "finalized" ||
    (group.status === "closed" &&
      Date.parse(group.replacementCutoff) <= now.getTime()),
});
