import type { Schemas } from "./api/client";
import type { IconName } from "@/components/icon";

export type RuleSet = Schemas["RuleSet"];
export type ScopeKind = "GLOBAL" | "REGION" | "ORGANIZATION";
/** For whom rules are set: everybody, a region code or an organization. */
export interface Scope { kind: ScopeKind; id: string }
export type Part = "ages" | "size" | "photos" | "calls";

export type FeatureKey = "callsEnabled" | "locationEnabled" | "imagesEnabled" | "expensesEnabled" | "eventsEnabled";
export interface Feature { key: FeatureKey; label: string; icon: IconName; off: string; on: string }

export type NumberKey = "registrationMinimumAge" | "registrationMaximumAge" | "joinMinimumAge" | "joinMaximumAge" | "groupMinimumSize" | "groupMaximumSize"
  | "maximumImageBytes" | "groupStorageBytes" | "maximumCallParticipants" | "maximumCallDurationSeconds";
export interface NumberRule {
  key: NumberKey;
  part: Part;
  label: string;
  /** What a person enters. Bytes are entered in decimal MB or GB, seconds in minutes. */
  unit: "years" | "members" | "people" | "MB" | "GB" | "minutes";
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
  { key: "maximumImageBytes", part: "photos", label: "Largest photo", unit: "MB", lowest: 1, isMinimum: false },
  { key: "groupStorageBytes", part: "photos", label: "Photo storage of a group", unit: "GB", lowest: 1, isMinimum: false },
  { key: "maximumCallParticipants", part: "calls", label: "Most people in a call", unit: "people", lowest: 2, isMinimum: false },
  { key: "maximumCallDurationSeconds", part: "calls", label: "Longest call", unit: "minutes", lowest: 1, isMinimum: false },
];
type SmallKey = Exclude<NumberKey, "maximumImageBytes" | "groupStorageBytes">;
const RANGES: readonly [SmallKey, SmallKey][] = [["registrationMinimumAge", "registrationMaximumAge"], ["joinMinimumAge", "joinMaximumAge"], ["groupMinimumSize", "groupMaximumSize"]];
/** Group refuses a lower value than the wider rules only for these. For other limits it would just have no effect. */
const AGES_FROM: readonly SmallKey[] = ["registrationMinimumAge", "joinMinimumAge"];

export const PARTS: readonly { part: Part; title: string }[] = [{ part: "ages", title: "Ages" }, { part: "size", title: "Group size" }, { part: "photos", title: "Photos" }, { part: "calls", title: "Calls" }];

/** Digits after the point. So every number of bytes has exactly one text, without rounding. */
const DIGITS = { MB: 6, GB: 9 } as const;
const isBytes = (unit: NumberRule["unit"]): unit is keyof typeof DIGITS => unit in DIGITS;

/** The value in the API's own unit. Bytes are text there, because they are 64-bit numbers. */
const valueOf = (rule: NumberRule, rules: RuleSet): number | undefined => (rules[rule.key] === undefined ? undefined : Number(rules[rule.key]));

function setValue(rule: NumberRule, rules: RuleSet, value: number): void {
  Object.assign(rules, { [rule.key]: isBytes(rule.unit) ? String(value) : value });
}

function textOf(rule: NumberRule, value: number): string {
  if (isBytes(rule.unit)) {
    const digits = String(value).padStart(DIGITS[rule.unit] + 1, "0");
    const split = digits.length - DIGITS[rule.unit];
    const rest = digits.slice(split).replace(/0+$/, "");
    return digits.slice(0, split) + (rest && `.${rest}`);
  }
  if (rule.unit === "minutes" && value % 60) return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
  return String(rule.unit === "minutes" ? value / 60 : value);
}

/** Undefined if this is no such number. */
function valueIn(rule: NumberRule, text: string): number | undefined {
  if (isBytes(rule.unit)) {
    const [, whole, rest = ""] = /^(\d{1,6})(?:\.(\d+))?$/.exec(text) ?? [];
    return whole === undefined || rest.length > DIGITS[rule.unit] ? undefined : Number(whole + rest.padEnd(DIGITS[rule.unit], "0"));
  }
  if (rule.unit === "minutes") {
    const [, minutes, seconds = "0"] = /^(\d{1,6})(?::([0-5]\d))?$/.exec(text) ?? [];
    return minutes === undefined ? undefined : Number(minutes) * 60 + Number(seconds);
  }
  return /^\d{1,6}$/.test(text) ? Number(text) : undefined;
}

/** For the hint below a label. */
export const HOW_TO_ENTER: Partial<Record<NumberRule["unit"], string>> = {
  years: "In years.", MB: "In MB, for example 10 or 2.5. 1 MB is 1,000,000 bytes.", GB: "In GB, for example 1 or 0.5. 1 GB is 1,000,000,000 bytes.", minutes: "In minutes, for example 60, or 1:30 for one and a half.",
};
const EXAMPLES: Partial<Record<NumberRule["unit"], string>> = { MB: "Enter a number of MB, for example 10 or 2.5.", GB: "Enter a number of GB, for example 1 or 0.5.", minutes: "Enter minutes, for example 60, or 1:30." };

const NOT_SET = "Not set here";

/** A value for people. `kind` is the scope that sets it, or undefined for what is in force. */
export function describeNumber(rule: NumberRule, rules: RuleSet, kind?: ScopeKind): string {
  const value = valueOf(rule, rules);
  if (value !== undefined) return rule.unit === "minutes" && value === 60 ? "1 minute" : `${textOf(rule, value)} ${rule.unit}`;
  return kind === undefined || kind === "GLOBAL" ? "No limit" : NOT_SET;
}

/** What somebody has entered or switched and not published yet. Only what they touched, so that everything else follows newer rules. */
export type Edits = Partial<Record<NumberKey, string>> & Partial<Record<FeatureKey, boolean>>;

/** A scope other than everybody can only switch something off. "On" there means: as the wider rules say. */
export const isOnHere = (rules: RuleSet, key: FeatureKey): boolean => rules[key] !== false;
export function numberText(rules: RuleSet, rule: NumberRule): string {
  const value = valueOf(rule, rules);
  return value === undefined ? "" : textOf(rule, value);
}

export interface Change { key: NumberKey | FeatureKey; label: string; before: string; after: string }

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
    const value = valueIn(rule, text);
    if (value === undefined) errors[rule.key] = EXAMPLES[rule.unit] ?? "Enter a whole number, for example 20.";
    else if (value < rule.lowest) errors[rule.key] = rule.lowest === 1 ? "Enter more than 0." : `Enter ${rule.lowest} or more.`;
    else setValue(rule, rules, value);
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

/** OPEN-05 of the business rules. */
const TESTED_PEOPLE = 8;

/** What will happen, for the question before publishing. One sentence for each kind of change. */
export function effectsOf(changes: readonly Change[], before: RuleSet, after: RuleSet): string[] {
  const effects = new Set<string>();
  const stricter = (key: NumberKey) => {
    const rule = NUMBERS.find((n) => n.key === key)!;
    const [was, is] = [valueOf(rule, before), valueOf(rule, after)];
    if (is === undefined) return false;
    return was === undefined || (rule.isMinimum ? is > was : is < was);
  };
  for (const { key } of changes) {
    if (key === "maximumCallParticipants" && (after[key] ?? 0) > TESTED_PEOPLE) effects.add(`CircleUp was approved for calls of up to ${TESTED_PEOPLE} people. Allow more only when a test has shown that it works.`);
    const feature = FEATURES.find((f) => f.key === key);
    if (feature) effects.add(`${feature.label}: ${after[feature.key] === false ? feature.off : feature.on}`);
    else if (key === "registrationMinimumAge" || key === "registrationMaximumAge") effects.add("Ages to register count for the next registration. Accounts that exist stay.");
    else if (!stricter(key as NumberKey)) continue;
    else if (key === "joinMinimumAge" || key === "joinMaximumAge") effects.add("Members outside the new ages stay in their groups, but their calls and location sharing end within 5 seconds and they cannot start anything new.");
    else if (key === "groupMinimumSize") effects.add("Groups with fewer members cannot do anything new until more people join. Their calls and location sharing end within 5 seconds.");
    else if (key === "groupMaximumSize") effects.add("Nobody is removed. Groups that have as many members or more take nobody new.");
    else if (key === "maximumImageBytes") effects.add("Photos that are already there stay, also larger ones.");
    else if (key === "groupStorageBytes") effects.add("Nothing is deleted. Groups that already use as much or more cannot add photos.");
    else if (key === "maximumCallParticipants") effects.add("In running calls with more people, those who joined last have to leave.");
    else if (key === "maximumCallDurationSeconds") effects.add("It counts from the start of a call, so a running call that has already lasted longer ends now.");
  }
  return [...effects];
}

/** The wider rules, as far as they are known. Without the right to read them, what is in force and not set here comes from them. Undefined: not stricter than these. */
export function widerRules(key: NumberKey, own: RuleSet, inForce: RuleSet, wider?: RuleSet): RuleSet | undefined {
  return wider ?? (own[key] !== undefined && own[key] === inForce[key] ? undefined : inForce);
}

/** The address of a page about the rules of this scope. */
export function rulesHref({ kind, id }: Scope, page: "" | "/edit" | "/history" = "", extra: Record<string, string> = {}): string {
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
