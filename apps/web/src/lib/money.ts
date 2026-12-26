/**
 * Money is a whole number of minor units, as a string from the API and as a bigint here. Never a floating-point
 * number: 0.1 + 0.2 is not 0.3, and amounts can be larger than a number holds exactly.
 */

/** Digits after the decimal point where they are not 2, from ISO 4217. Not from Intl, whose table differs, for example for IQD. */
const DIGITS: Record<string, number> = {
  ...Object.fromEntries("BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX VND VUV XAF XOF XPF".split(" ").map((code) => [code, 0])),
  ...Object.fromEntries("BHD IQD JOD KWD LYD OMR TND".split(" ").map((code) => [code, 3])),
};

/** The currencies that Expense accepts. */
export const CURRENCIES = `
AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC
CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR
ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK
MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE
SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XCG XOF XPF
YER ZAR ZMW ZWG`.trim().split(/\s+/);

export const MAXIMUM_AMOUNT = 1_000_000_000_000n;
/** 100% in basis points. */
export const WHOLE = 10_000n;

export function currencyDigits(code: string): number {
  return DIGITS[code] ?? 2;
}

/** A whole number of the smallest units as a decimal, exactly. */
export function toDecimal(units: bigint, digits: number): string {
  const text = (units < 0n ? -units : units).toString().padStart(digits + 1, "0");
  const decimal = digits ? `${text.slice(0, -digits)}.${text.slice(-digits)}` : text;
  return units < 0n ? `-${decimal}` : decimal;
}

/**
 * A typed decimal as a whole number of the smallest units. Undefined if it is not a number or has too many decimals.
 * Commas are refused: "12,50" is twelve and a half to some people and 1,250 to others.
 */
export function parseDecimal(text: string, digits: number): bigint | undefined {
  const match = /^(\d{1,16})(?:\.(\d*))?$/.exec(text.trim());
  if (!match) return undefined;
  const fraction = match[2] ?? "";
  if (fraction.length > digits) return undefined;
  return BigInt(match[1]! + fraction.padEnd(digits, "0"));
}

/** For example "INR 1,250.50". The code, not a symbol, because several currencies share "$". */
export function formatMoney(minor: bigint | string, code: string): string {
  const [whole, fraction] = toDecimal(BigInt(minor), currencyDigits(code)).split(".");
  const grouped = whole!.replace(/\B(?=(\d{3})+$)/g, ",");
  return `${code} ${grouped}${fraction ? `.${fraction}` : ""}`;
}

/** The same shares as `split_equal` in services/expense-svc/src/expense_svc/money.py: what is left goes to the lowest account IDs, one unit each. */
export function splitEqually(total: bigint, accounts: readonly string[]): Map<string, bigint> {
  const count = BigInt(accounts.length);
  return new Map([...accounts].sort().map((account, index) => [account, total / count + (BigInt(index) < total % count ? 1n : 0n)]));
}

/** The same shares as `split_percentage` there: what is left goes to whoever lost most by rounding down. The basis points must add up to WHOLE. */
export function splitByPercentage(total: bigint, points: ReadonlyMap<string, bigint>): Map<string, bigint> {
  const parts = [...points].map(([account, share]) => ({ account, units: total * share / WHOLE, lost: total * share % WHOLE }));
  const left = Number(total - sum(parts.map((part) => part.units)));
  parts.sort((a, b) => (a.lost !== b.lost ? (a.lost > b.lost ? -1 : 1) : a.account < b.account ? -1 : 1));
  return new Map(parts.map(({ account, units }, index) => [account, index < left ? units + 1n : units]));
}

export const absolute = (value: bigint) => (value < 0n ? -value : value);
export const sum = (values: Iterable<bigint>) => [...values].reduce((total, value) => total + value, 0n);
