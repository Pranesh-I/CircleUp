import type { Schemas } from "./api/client";
import type { IconName } from "@/components/icon";

export type RuleSet = Schemas["RuleSet"];
export type ScopeKind = "GLOBAL" | "REGION" | "ORGANIZATION";
/** For whom rules are set: everybody, a region code or an organization. */
export interface Scope { kind: ScopeKind; id: string }
export type Part = "features" | "ages" | "size";

export type FeatureKey = "callsEnabled" | "locationEnabled" | "imagesEnabled" | "expensesEnabled" | "eventsEnabled";
export interface Feature { key: FeatureKey; label: string; icon: IconName; off: string; on: string }

export type NumberKey = "registrationMinimumAge" | "registrationMaximumAge" | "joinMinimumAge" | "joinMaximumAge" | "groupMinimumSize" | "groupMaximumSize";
export interface NumberRule {
  key: NumberKey;
  part: Part;
  label: string;
  unit: string;
  /** The lowest value that Group accepts from anybody. */
  lowest: number;
  isMinimum: boolean;
  /** Only the highest ages may be missing in the rules for everybody: then there is no limit. */
  mayBeOpen?: boolean;
}

/** Calls first: they are what is switched off in a hurry. */
export const FEATURES: readonly Feature[] = [
  { key: "callsEnabled", label: "Calls", icon: "call", off: "Running calls end within 5 seconds, and nobody can start or join one.", on: "Members can start and join calls again. Calls that ended do not resume." },
  { key: "locationEnabled", label: "Location", icon: "map", off: "Location sharing that is on ends within 5 seconds. Nobody can share a location, see one or add a place.", on: "Members can share their location again. Sharing that ended does not resume." },
  { key: "imagesEnabled", label: "Photos", icon: "photo", off: "Nobody can look at photos or add any. Nothing is deleted.", on: "Members see their photos again and can add new ones." },
  { key: "expensesEnabled", label: "Expenses", icon: "money", off: "Nobody can look at expenses, add or change them. Everybody can still settle their debts.", on: "Members see their expenses again and can add new ones." },
  { key: "eventsEnabled", label: "Events", icon: "event", off: "Nobody can look at events, plan or answer them. Nothing is deleted.", on: "Members see their events again and can plan new ones." },
];

export const NUMBERS: readonly NumberRule[] = [
  { key: "registrationMinimumAge", part: "ages", label: "Youngest age to register", unit: "years", lowest: 18, isMinimum: true },
  { key: "registrationMaximumAge", part: "ages", label: "Oldest age to register", unit: "years", lowest: 18, isMinimum: false, mayBeOpen: true },
  { key: "joinMinimumAge", part: "ages", label: "Youngest age to be in a group", unit: "years", lowest: 18, isMinimum: true },
  { key: "joinMaximumAge", part: "ages", label: "Oldest age to be in a group", unit: "years", lowest: 18, isMinimum: false, mayBeOpen: true },
  { key: "groupMinimumSize", part: "size", label: "Fewest members of a group", unit: "members", lowest: 2, isMinimum: true },
  { key: "groupMaximumSize", part: "size", label: "Most members of a group", unit: "members", lowest: 2, isMinimum: false },
];
const RANGES: readonly [NumberKey, NumberKey][] = [["registrationMinimumAge", "registrationMaximumAge"], ["joinMinimumAge", "joinMaximumAge"], ["groupMinimumSize", "groupMaximumSize"]];
/** Group refuses a lower value than the wider rules only for these. For other limits it would just have no effect. */
const AGES_FROM: readonly NumberKey[] = ["registrationMinimumAge", "joinMinimumAge"];

export const PARTS: readonly { part: Part; title: string }[] = [{ part: "ages", title: "Ages" }, { part: "size", title: "Group size" }];

const NOT_SET = "Not set here";

/** A value for people. `kind` is the scope that sets it, or undefined for what is in force. */
export function describeNumber(rule: NumberRule, rules: RuleSet, kind?: ScopeKind): string {
  const value = rules[rule.key];
  if (value !== undefined) return `${value} ${rule.unit}`;
  return kind === undefined || kind === "GLOBAL" ? "No limit" : NOT_SET;
}

/** What somebody has entered or switched and not published yet. Only what they touched, so that everything else follows newer rules. */
export type Edits = Partial<Record<NumberKey, string>> & Partial<Record<FeatureKey, boolean>>;

/** A scope other than everybody can only switch something off. "On" there means: as the wider rules say. */
export const isOnHere = (rules: RuleSet, key: FeatureKey): boolean => rules[key] !== false;
export const numberText = (rules: RuleSet, key: NumberKey): string => String(rules[key] ?? "");

export interface Change { key: NumberKey | FeatureKey; label: string; before: string; after: string }

function numberIn(text: string): number | undefined {
  return /^\d{1,6}$/.test(text) ? Number(text) : undefined;
}

/** What these edits make of the rules of one scope. The result has everything that was not edited too: publishing replaces all of them. */
export function applyEdits(kind: ScopeKind, current: RuleSet, edits: Edits, wider?: RuleSet): { rules: RuleSet; changes: Change[]; errors: Partial<Record<NumberKey, string>> } {
  const rules: RuleSet = { ...current };
  const errors: Partial<Record<NumberKey, string>> = {};
  for (const rule of NUMBERS) {
    const text = edits[rule.key]?.trim();
    if (text === undefined) continue;
    if (text === "") {
      if (kind === "GLOBAL" && !rule.mayBeOpen) errors[rule.key] = "Enter a number. The rules for everybody need this value.";
      delete rules[rule.key];
      continue;
    }
    const value = numberIn(text);
    if (value === undefined) errors[rule.key] = "Enter a whole number, for example 20.";
    else if (value < rule.lowest) errors[rule.key] = `Enter ${rule.lowest} or more.`;
    else rules[rule.key] = value;
  }
  for (const { key } of FEATURES) {
    const on = edits[key];
    if (on === undefined || on === isOnHere(current, key)) continue;
    if (on && kind !== "GLOBAL") delete rules[key];
    else rules[key] = on;
  }
  for (const key of AGES_FROM) {
    const [own, limit] = [rules[key], wider?.[key]];
    if (kind !== "GLOBAL" && !errors[key] && own !== undefined && limit !== undefined && own < limit) errors[key] = `Enter ${limit} or more: that is the youngest age in the wider rules.`;
  }
  for (const [low, high] of RANGES) {
    // Together with the wider rules, the higher minimum and the lower maximum count.
    const least = Math.max(rules[low] ?? 0, wider?.[low] ?? 0);
    const most = Math.min(rules[high] ?? Infinity, wider?.[high] ?? Infinity);
    if (least > most && !errors[low] && !errors[high]) errors[edits[high] !== undefined ? high : low] = `This does not fit: the lowest value would be ${least} and the highest ${most}.`;
  }
  return { rules, changes: Object.keys(errors).length > 0 ? [] : differences(kind, current, rules), errors };
}

/** What is different between two sets of rules of the same scope, in the order of the page. */
export function differences(kind: ScopeKind, before: RuleSet, after: RuleSet): Change[] {
  const onOff = (rules: RuleSet, key: FeatureKey) => (isOnHere(rules, key) ? "On" : "Off");
  return [
    ...FEATURES.map(({ key, label }) => ({ key, label, before: onOff(before, key), after: onOff(after, key) })),
    ...NUMBERS.map((rule) => ({ key: rule.key, label: rule.label, before: describeNumber(rule, before, kind), after: describeNumber(rule, after, kind) })),
  ].filter((change) => change.before !== change.after);
}

/** What will happen, for the question before publishing. One sentence for each kind of change. */
export function effectsOf(changes: readonly Change[], before: RuleSet, after: RuleSet): string[] {
  const effects = new Set<string>();
  const stricter = (key: NumberKey) => {
    const [was, is] = [before[key], after[key]];
    if (is === undefined) return false;
    return was === undefined || (NUMBERS.find((n) => n.key === key)!.isMinimum ? is > was : is < was);
  };
  for (const { key } of changes) {
    const feature = FEATURES.find((f) => f.key === key);
    if (feature) effects.add(`${feature.label}: ${after[feature.key] === false ? feature.off : feature.on}`);
    else if (key === "registrationMinimumAge" || key === "registrationMaximumAge") effects.add("Ages to register count for the next registration. Accounts that exist stay.");
    else if (!stricter(key as NumberKey)) continue;
    else if (key === "joinMinimumAge" || key === "joinMaximumAge") effects.add("Members outside the new ages stay in their groups, but their calls and location sharing end within 5 seconds and they cannot start anything new.");
    else if (key === "groupMinimumSize") effects.add("Groups with fewer members cannot do anything new until more people join. Their calls and location sharing end within 5 seconds.");
    else if (key === "groupMaximumSize") effects.add("Nobody is removed. Groups that have as many members or more take nobody new.");
  }
  return [...effects];
}

/** The wider rules, as far as they are known. Without the right to read them, what is in force and not set here comes from them. Undefined: not stricter than these. */
export function widerRules(key: NumberKey, own: RuleSet, inForce: RuleSet, wider?: RuleSet): RuleSet | undefined {
  return wider ?? (own[key] !== undefined && own[key] === inForce[key] ? undefined : inForce);
}

/** The address of a page about the rules of this scope. */
export function rulesHref({ kind, id }: Scope, page: "" | "/edit" = "", extra: Record<string, string> = {}): string {
  const query = new URLSearchParams({ ...(kind === "REGION" && { region: id }), ...(kind === "ORGANIZATION" && { organization: id }), ...extra }).toString();
  return `/rules${page}${query && `?${query}`}`;
}

/** "India (IN)", or "India (IN-KA)" for a part of it. */
export function regionName(code: string): string {
  try {
    const country = new Intl.DisplayNames("en", { type: "region", fallback: "none" }).of(code.slice(0, 2));
    return country ? `${country} (${code})` : code;
  } catch {
    return code;
  }
}
