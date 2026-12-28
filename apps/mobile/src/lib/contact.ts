export interface ContactAddress { kind: "email" | "phone"; address: string }

export const CONTACT_HINT = "Enter an email address, or a phone number with its country code, such as +91 98765 43210.";

/** Email or E.164 phone number. Whether it exists is for the server to find out. */
export function parseContact(text: string): ContactAddress | undefined {
  if (/^[^\s@]+@[^\s@]+$/.test(text)) return { kind: "email", address: text };
  const digits = text.replace(/[\s()-]/g, "");
  return /^\+[1-9]\d{6,14}$/.test(digits) ? { kind: "phone", address: digits } : undefined;
}

export const EMAIL_HINT = "Enter an email address, such as asha@example.com.";

/** Only an email address: CircleUp sends no text messages, so nobody could verify a phone number (CU-225). */
export function parseEmail(text: string): ContactAddress | undefined {
  const contact = parseContact(text);
  return contact?.kind === "email" ? contact : undefined;
}

/** What a phone number gets. The link stands in the message itself, because the person may have no account yet. */
export const invitationText = (groupName: string, url: string) => `Join ${groupName} on CircleUp: ${url}`;

/** Opens WhatsApp with the message ready. The owner presses send there. */
export const whatsAppHref = (phone: string, text: string) => `https://wa.me/${phone.replace("+", "")}?text=${encodeURIComponent(text)}`;

/** Opens the phone's own message app. The text message goes from the owner's number and plan. */
export const smsHref = (phone: string, text: string) => `sms:${phone}?body=${encodeURIComponent(text)}`;
