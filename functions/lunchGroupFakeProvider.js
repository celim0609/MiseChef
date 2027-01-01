// Synthetic provider for emulator acceptance only. No HTTP calls or booking method.
import { randomUUID } from "node:crypto";
export const fakeLunchProvider = ({
  feeMinor = 1001,
  delay = 0,
  stale = false,
  calls = [],
} = {}) => ({
  environment: "sandbox",
  async createQuote(request) {
    calls.push(structuredClone(request));
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    return {
      quotationId: `fake-${randomUUID()}`,
      serviceType: request.data.serviceType,
      stops: request.data.stops,
      expiresAt: new Date(Date.now() + (stale ? -1 : 15 * 60000)).toISOString(),
      priceBreakdown: { total: (feeMinor / 100).toFixed(2), currency: "MYR" },
    };
  },
});
