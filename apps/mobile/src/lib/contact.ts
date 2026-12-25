export interface ContactAddress { kind: "email" | "phone"; address: string }

export const CONTACT_HINT = "Enter an email address, or a phone number with its country code, such as +91 98765 43210.";

/** Email or E.164 phone number. Whether it exists is for the server to find out. */
export function parseContact(text: string): ContactAddress | undefined {
  if (/^[^\s@]+@[^\s@]+$/.test(text)) return { kind: "email", address: text };
  const digits = text.replace(/[\s()-]/g, "");
  return /^\+[1-9]\d{6,14}$/.test(digits) ? { kind: "phone", address: digits } : undefined;
}
