import { regionName } from "./rules";

/** For fields. Identity checks everything again. */
export const NAME_LENGTH = 100;

export function nameProblem(name: string): string | undefined {
  return name.trim() ? undefined : "Enter a name.";
}

export const regionCode = (text: string): string => text.trim().toUpperCase();
export function regionProblem(text: string): string | undefined {
  const code = regionCode(text);
  return /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/.test(code) && regionName(code) !== code ? undefined : "Enter a country code such as IN, or with a part of it such as IN-KA.";
}

export type AddressKind = "EMAIL" | "PHONE";
/** Spaces and the like in a phone number are for people. The + and the country code are needed. */
export const cleanAddress = (kind: AddressKind, text: string): string => (kind === "EMAIL" ? text.trim() : text.replace(/[\s()./-]/g, ""));
export function addressProblem(kind: AddressKind, text: string): string | undefined {
  const address = cleanAddress(kind, text);
  if (kind === "EMAIL") return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address) ? undefined : "Enter an email address such as name@example.com.";
  return /^\+[1-9]\d{7,14}$/.test(address) ? undefined : "Enter the number with + and the country code, for example +91 98765 43210.";
}
