import { describe, expect, it } from "vitest";
import { canRemind, describeDebt, describeProposal, readPayment, toDebts } from "@/expenses/debts";
import type { Schemas } from "@/lib/api/client";

const owes = (netMinor: string, part: Partial<Schemas["Obligation"]> = {}): Schemas["Obligation"] => ({ groupId: "g", currencyCode: "INR", counterpartyAccountId: "r", netMinor, counterpartyDisplayName: "Ravi", ...part });
const pays = (payer: string, payee: string, amountMinor: string, part: Partial<Schemas["Settlement"]> = {}): Schemas["Settlement"] => ({
  settlementId: `${payer}${payee}${amountMinor}`, groupId: "g", payerAccountId: payer, payeeAccountId: payee, currencyCode: "INR", amountMinor,
  status: "SETTLEMENT_STATUS_PROPOSED", proposerAccountId: payer, counterpartyDisplayName: "Ravi", ...part,
});

describe("one's own debts in a group", () => {
  it("offers what is not in open payments already", () => {
    const [debt] = toDebts("g", "a", [owes("-4500"), owes("900", { groupId: "other" })], [pays("a", "r", "2000"), pays("r", "m", "50")]);
    expect(debt).toMatchObject({ name: "Ravi", netMinor: -4500n, availableMinor: 2500n, proposals: [{ amountMinor: "2000", iPay: true, iProposed: true }] });
    expect(describeDebt(debt!)).toBe("You owe Ravi INR 45.00");
    expect(describeProposal(debt!, debt!.proposals[0]!)).toBe("You paid Ravi INR 20.00");
  });

  it("does not count a payment in the other direction, and never offers less than nothing", () => {
    expect(toDebts("g", "a", [owes("4500")], [pays("a", "r", "100")])[0]!.availableMinor).toBe(4500n);
    expect(toDebts("g", "a", [owes("4500")], [pays("r", "a", "5000")])[0]!.availableMinor).toBe(0n);
  });

  it("keeps a payment whose debt is gone, so that it can be answered", () => {
    const [debt, ...others] = toDebts("g", "a", [], [pays("r", "a", "2000")]);
    expect(others).toEqual([]);
    expect(debt).toMatchObject({ name: "Ravi", netMinor: 0n, availableMinor: 0n, currency: "INR", proposals: [{ iPay: false, iProposed: false }] });
    expect(describeDebt(debt!)).toBe("You and Ravi owe each other nothing");
  });

  it("reminds only who owes me something that is not being paid already", () => {
    const can = (net: string, paid: Schemas["Settlement"][] = []) => canRemind(toDebts("g", "a", [owes(net)], paid)[0]!);
    expect([can("4500"), can("-4500"), can("4500", [pays("r", "a", "2000")]), can("4500", [pays("r", "a", "4500")])]).toEqual([true, false, true, false]);
    expect(toDebts("g", "a", [owes("4500", { nextReminderTime: "2027-01-02T10:00:00Z" })], [])[0]!.nextReminderTime).toBe("2027-01-02T10:00:00Z");
  });

  it("copes with a deleted account", () => expect(toDebts("g", "a", [owes("5", { counterpartyDisplayName: "" })], [])[0]!.name).toBe("Unknown person"));
});

describe("recording a payment", () => {
  const debt = (net: string) => toDebts("g", "a", [owes(net)], [])[0]!;

  it("goes from the one who owes to the other", () => {
    expect(readPayment(debt("-4500"), "20")).toEqual({ body: { payerAccountId: "a", payeeAccountId: "r", amountMinor: "2000" } });
    expect(readPayment(debt("4500"), "45.00")).toEqual({ body: { payerAccountId: "r", payeeAccountId: "a", amountMinor: "4500" } });
  });

  it.each([["", /^Enter an amount such as 12\.00/], ["0", /^Enter/], ["1,00", /^Enter/], ["45.01", /^At most INR 45\.00/]])("refuses %j", (text, problem) => {
    expect(readPayment(debt("-4500"), text)).toEqual({ problem: expect.stringMatching(problem) });
  });
});
