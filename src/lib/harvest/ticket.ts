import { HARVEST_ACTIVITY_NAME, HARVEST_ACTIVITY_SHORT_NAME } from "./constants";
import { resolveActivityPrice, type PriceVigencia } from "../pricing/resolve-price";
import { weighingAmounts } from "./weight";

export type PayPreview = { unitPrice: number; totalEarned: number };

export function previewPay(
  libras: number,
  schedule: PriceVigencia[] | undefined,
  defaultPrice: number | null | undefined,
  date: string,
): PayPreview | null {
  if ((defaultPrice == null || !Number.isFinite(defaultPrice)) && (!schedule || schedule.length === 0)) {
    return null;
  }
  const unitPrice = resolveActivityPrice(schedule ?? [], defaultPrice, date);
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) return null;
  const amounts = weighingAmounts(libras, unitPrice);
  return { unitPrice: amounts.unitPrice, totalEarned: amounts.totalEarned };
}

export function harvestPrice(
  activities: { shortName?: string | null; name?: string; defaultPrice?: number; priceSchedule?: PriceVigencia[] }[],
): { schedule: PriceVigencia[] | undefined; defaultPrice: number | null } | null {
  const activity = activities.find(
    (row) => row.shortName === HARVEST_ACTIVITY_SHORT_NAME || row.name === HARVEST_ACTIVITY_NAME,
  );
  if (!activity) return null;
  return {
    schedule: activity.priceSchedule,
    defaultPrice: activity.defaultPrice ?? null,
  };
}

/** Eight local digits become a Guatemala WhatsApp number. */
export function guatemalaWhatsAppNumber(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 8) return `502${digits}`;
  if (digits.startsWith("502") && digits.length === 11) return digits;
  return null;
}

export function receiptText(input: {
  name: string;
  pante: string;
  madurez: string;
  sacos: number;
  libras: number;
  pay: number | null;
  number: number;
}): string {
  const pay = input.pay == null ? "" : ` Pago Q${input.pay.toFixed(2)}.`;
  return `${input.name}. ${input.pante}. ${input.madurez}. ${input.sacos} sacos. ${input.libras.toFixed(2)} lb.${pay} Recibo ${input.number}.`;
}
