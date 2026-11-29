// NEW CRM, round 1b — money. Pure, shared by the server and the page, so the totals a user sees are computed
// by the same function the tests import (standing rule: a harness imports the shipped function).
//
// Amounts are whole units of the opportunity's own currency, excluding VAT (Q15). The AED-to-EGP rate is the
// Administrator's, stored as an integer of ten-thousandths (`scaled`, so "13.45" is 134500); it is never
// fetched from anywhere (operator decision). Conversion is done in BigInt: amount × scaled can pass 2^53.

const ANNUAL_MULTIPLIER = Object.freeze({ per_year: 1, per_month: 12, per_quarter: 4, total: 1 });

// The annual value of one sale, in its own currency: per month × 12, per quarter × 4, per year and total × 1.
export function annualValue(sale) {
  const multiplier = ANNUAL_MULTIPLIER[sale?.basis];
  const amount = Number(sale?.amount);
  if (!multiplier || !Number.isSafeInteger(amount) || amount < 0) return 0;
  return amount * multiplier;
}

// Beyond Number.MAX_SAFE_INTEGER a total is returned as its exact decimal STRING rather than a rounded Number
// (verification finding, 22 Sep: the contract's own bounds allow sums past 2^53). Below it, a plain Number.
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const exact = (big) => (big <= MAX_SAFE ? Number(big) : big.toString());
const toBig = (v) => (typeof v === "bigint" ? v : typeof v === "string" && /^\d+$/.test(v) ? BigInt(v) : BigInt(Math.trunc(Number(v) || 0)));

// THE one rounding rule: AED × scaled ten-thousandths, rounded half up, in BigInt. Both exports use it.
const convertBig = (a, r) => (a > 0n && r > 0n ? (a * r + 5000n) / 10000n : 0n);

// AED → EGP at `scaled` ten-thousandths, rounded half up, in integers only.
export function convertAedToEgp(aed, scaled) {
  return exact(convertBig(toBig(aed), toBig(scaled)));
}

// Sum the annual values of `opportunities` (each carrying { basis, amount, currency } either flat or under
// `sale`). With a rate, AED is converted and added to the EGP total; without one, converted and total are null
// and the page shows AED separately.
export function pipelineTotals(opportunities, exchangeRate) {
  let egp = 0n; let aed = 0n;
  for (const o of opportunities || []) {
    const sale = o && o.sale ? o.sale : o;
    const value = BigInt(annualValue(sale));
    if (sale?.currency === "AED") aed += value; else if (sale?.currency === "EGP") egp += value;
  }
  const scaled = Number(exchangeRate?.scaled);
  if (!exchangeRate || !Number.isSafeInteger(scaled) || scaled <= 0) {
    return { egp: exact(egp), aed: exact(aed), converted: null, total: null, rate: null, asOf: null };
  }
  const converted = convertBig(aed, BigInt(scaled));
  return { egp: exact(egp), aed: exact(aed), converted: exact(converted), total: exact(egp + converted), rate: String(exchangeRate.rate), asOf: String(exchangeRate.asOf) };
}
