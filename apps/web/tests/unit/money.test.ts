import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { CURRENCIES, currencyDigits, formatMoney, parseDecimal, splitByPercentage, splitEqually, sum, toDecimal } from "@/lib/money";

it.each([
  ["10050", "INR", "INR 100.50"], ["5", "INR", "INR 0.05"], ["-123456789", "EUR", "EUR -1,234,567.89"], ["1500", "JPY", "JPY 1,500"],
  ["1500", "KWD", "KWD 1.500"], ["1500", "IQD", "IQD 1.500"], ["0", "USD", "USD 0.00"], ["9223372036854775807", "INR", "INR 92,233,720,368,547,758.07"],
])("shows %s minor units of %s as %s", (minor, code, text) => expect(formatMoney(minor, code)).toBe(text));

it.each([["100", 2, 10000n], ["100.5", 2, 10050n], ["0.29", 2, 29n], ["1.005", 3, 1005n], ["7", 0, 7n], [" 12. ", 2, 1200n], ["90071992547409.93", 2, 9007199254740993n]] as const)(
  "reads %s with %i decimals", (text, digits, units) => {
    expect(parseDecimal(text, digits)).toBe(units);
  });

it.each([["", 2], ["1.005", 2], ["1.5", 0], ["12,50", 2], ["1,250.00", 2], ["-1", 2], ["1e3", 2], [".5", 2], ["abc", 2], ["१२", 2]])("refuses %j with %i decimals", (text, digits) => {
  expect(parseDecimal(text, digits)).toBeUndefined();
});

it("reads back what it writes", () => {
  for (const digits of [0, 2, 3]) for (const units of [0n, 1n, 99n, 100n, 123456n]) expect(parseDecimal(toDecimal(units, digits), digits)).toBe(units);
});

// The same cases as services/expense-svc/tests/test_money.py.
it("divides equally like Expense, whatever the order", () => {
  expect(Object.fromEntries(splitEqually(10_000n, ["c", "a", "b"]))).toEqual({ a: 3334n, b: 3333n, c: 3333n });
  expect(Object.fromEntries(splitEqually(1n, ["b", "a", "c"]))).toEqual({ a: 1n, b: 0n, c: 0n });
});

it.each([
  [100n, { a: 3333n, b: 3333n, c: 3334n }, { a: 33n, b: 33n, c: 34n }], [1n, { b: 5000n, a: 5000n }, { a: 1n, b: 0n }],
  [10n, { a: 1000n, b: 2500n, c: 6500n }, { a: 1n, b: 3n, c: 6n }], [5n, { a: 3000n, b: 7000n }, { a: 2n, b: 3n }], [7n, { a: 0n, b: 10_000n }, { a: 0n, b: 7n }],
])("divides %s by percentage like Expense", (total, points, expected) => {
  const shares = splitByPercentage(total, new Map(Object.entries(points)));
  expect(Object.fromEntries(shares)).toEqual(expected);
  expect(sum(shares.values())).toBe(total);
});

it("offers exactly the currencies that Expense accepts", () => {
  const source = readFileSync(new URL("../../../../services/expense-svc/src/expense_svc/currencies.py", import.meta.url), "utf8");
  const accepted = /frozenset\("""([\s\S]*?)"""/.exec(source)![1]!.trim().split(/\s+/);
  expect(CURRENCIES).toEqual(accepted);
  expect(CURRENCIES.filter((code) => currencyDigits(code) !== 2)).toHaveLength(23);
});
