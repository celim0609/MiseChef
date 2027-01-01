import React from "react";
import { type LunchGroup, money } from "./services/lunchGroupService";
import {
  acceptsParticipants,
  lunchDate,
  lunchDateTime,
  ownServiceDates,
} from "./lunchCustomerPresentation";
const countLabel = (count: number, singular: string, plural = `${singular}s`) =>
  `${count} ${count === 1 ? singular : plural}`;
const section =
  "space-y-3 rounded-2xl border border-outline-variant/50 bg-white p-4 sm:p-5";
export function LunchDeliveryDetails({ group }: { group: LunchGroup }) {
  const dates = ownServiceDates(group);
  return (
    <section aria-labelledby="group-delivery-details" className={section}>
      <h2
        id="group-delivery-details"
        className="text-lg font-bold text-primary"
      >
        Delivery Details
      </h2>
      <p className="text-sm">
        {group.mode === "same_address"
          ? "Same Address · Shared delivery destination"
          : "Nearby Addresses · Delivery to your address"}{" "}
        · Malaysia time (MYT)
      </p>
      <div className="space-y-3">
        {dates.map((date) => {
          const own = group.mine?.deliveryDays?.find(
            (day) => day.date === date,
          )?.address;
          const address =
            own ||
            (!group.mine && group.mode === "same_address"
              ? { formattedAddress: group.location.formattedAddress, unit: "" }
              : null);
          return (
            <div key={date} className="text-sm">
              <p className="font-bold">
                {lunchDate(date)} · {group.window.start}–{group.window.end}
              </p>
              <p className="mt-1 break-words">
                {address
                  ? [address.formattedAddress, address.unit]
                      .filter(Boolean)
                      .join(", ")
                  : group.mine
                    ? "Contact the merchant if your saved address is missing."
                    : "Choose your delivery address when reserving."}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
export function LunchYourOrder({ group }: { group: LunchGroup }) {
  const days = group.mine?.deliveryDays;
  return (
    <section aria-labelledby="group-your-order" className={section}>
      <h2 id="group-your-order" className="text-lg font-bold text-primary">
        Your Order
      </h2>
      {!group.mine ? (
        <p className="text-sm">
          Choose your lunches from the existing menu or Weekly Plans to reserve
          a place.
        </p>
      ) : !days?.length ? (
        <p className="text-sm">
          Contact the merchant for your saved meal details.
        </p>
      ) : (
        <div className="space-y-4">
          {days.map((day) => (
            <div key={day.date} className="space-y-2">
              {(group.duration === "week" || days.length > 1) && (
                <h3 className="border-b pb-1 text-sm font-bold">
                  {lunchDate(day.date)}
                </h3>
              )}
              {day.items.map((item, index) => (
                <article key={index} className="flex min-w-0 gap-3">
                  {item.photoUrl ? (
                    <img
                      className="h-16 w-16 shrink-0 rounded-xl object-cover"
                      src={item.photoUrl}
                      alt={item.name}
                    />
                  ) : (
                    <div
                      aria-hidden="true"
                      className="h-16 w-16 shrink-0 rounded-xl bg-surface-container-low"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-bold">
                      {item.quantity} × {item.name}
                    </p>
                    {item.options.length > 0 && (
                      <ul className="mt-1 space-y-1 text-sm text-on-surface-variant">
                        {item.options.map((option, i) => (
                          <li key={i}>
                            {option.label}: {option.name}
                            {option.quantity > 1 ? ` × ${option.quantity}` : ""}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ))}
        </div>
      )}
      {group.mine?.notes && (
        <div className="border-t pt-3 text-sm">
          <h3 className="font-bold">Order notes</h3>
          <p className="mt-1 whitespace-pre-wrap break-words">
            {group.mine.notes}
          </p>
        </div>
      )}
    </section>
  );
}
export function LunchCustomerGroupSummary({ group }: { group: LunchGroup }) {
  const open =
    group.status === "collecting" && Date.parse(group.cutoff) > Date.now();
  const status = open
    ? "Open for reservations"
    : group.status === "finalized"
      ? "Group complete"
      : acceptsParticipants(group)
        ? "Replacement places available"
        : "Closed to new reservations";
  return (
    <section aria-labelledby="group-customer-summary" className={section}>
      <h2
        id="group-customer-summary"
        className="text-lg font-bold text-primary"
      >
        Group Summary
      </h2>
      <p className="text-sm">
        <strong>{group.name}</strong> · {status}
      </p>
      <div className="space-y-3">
        {group.days.map((day) => (
          <div
            key={day.date}
            className="rounded-xl bg-surface-container-low p-3 text-sm"
          >
            <p className="font-bold">{lunchDate(day.date)}</p>
            <p>
              {open
                ? `${countLabel(day.reserved, "participant")} reserved · ${countLabel(day.portions, "lunch portion")}`
                : group.status === "finalized"
                  ? `${countLabel(day.paid, "paid participant")} · ${countLabel(day.paidPortions, "paid lunch portion")}`
                  : `${countLabel(day.reserved, "reservation")} · ${countLabel(day.paid, "paid participant")} · ${countLabel(day.portions, "lunch portion")}`}
            </p>
            {group.freeDelivery.enabled && (
              <>
                <p className="mt-1">
                  Free-delivery target: {group.freeDelivery.threshold}{" "}
                  {group.freeDelivery.countBy === "addresses"
                    ? "distinct delivery addresses"
                    : "eligible lunch portions"}
                  {open ? ` · ${day.progress} reserved` : ""}
                </p>
                {open && (
                  <progress
                    aria-label={`${day.date} reservation progress`}
                    className="mt-1 h-2 w-full accent-emerald-700"
                    value={Math.min(day.progress, group.freeDelivery.threshold)}
                    max={group.freeDelivery.threshold}
                  />
                )}
              </>
            )}
            {group.mine?.financial?.days[day.date] ? (
              <p className="mt-1">
                Your final delivery charge:{" "}
                {money(group.mine.financial.days[day.date].deliveryMinor)}
                {group.mine.financial.days[day.date].freeDeliveryApproved
                  ? " · Free delivery confirmed"
                  : ""}
              </p>
            ) : (
              open && (
                <p className="mt-1">
                  Your estimated delivery fee:{" "}
                  {day.estimatedFeeMinor === null
                    ? "To be confirmed"
                    : money(day.estimatedFeeMinor)}
                </p>
              )
            )}
          </div>
        ))}
      </div>
      {open && (
        <p className="text-xs">
          Reserve by {lunchDateTime(group.cutoff)} MYT. Delivery charges and any
          free delivery are confirmed when the group closes.
        </p>
      )}
    </section>
  );
}
