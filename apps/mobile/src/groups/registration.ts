export interface Registration { displayName: string; dateOfBirth: string }
export type Problems = Partial<Record<keyof Registration, string>>;

/** "14 8 1999", "14/08/1999" or "14.8.1999" to 1999-08-14. Undefined if there is no such day. */
export function parseDay(text: string): string | undefined {
  const found = /^(\d{1,2})[\s./-]+(\d{1,2})[\s./-]+(\d{4})$/.exec(text.trim());
  if (!found) return undefined;
  const [day, month, year] = found.slice(1).map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : undefined;
}

/** Only what the form itself can know. Whether somebody is old enough is the server's decision. */
export function check(input: { displayName: string; birthday: string }, today = new Date().toISOString().slice(0, 10)): { registration?: Registration; problems: Problems } {
  const problems: Problems = {};
  const displayName = input.displayName.trim();
  const dateOfBirth = parseDay(input.birthday);
  if (!displayName) problems.displayName = "Enter the name other members will see.";
  if (!dateOfBirth) problems.dateOfBirth = "Enter the day, the month and the year, for example 14 8 1999.";
  else if (dateOfBirth > today) problems.dateOfBirth = "Your date of birth cannot be in the future.";
  return Object.keys(problems).length || !dateOfBirth ? { problems } : { registration: { displayName, dateOfBirth }, problems };
}

/** The profile, where an address is usually verified, does not exist yet. */
export const REFUSALS = {
  CONTACT_NOT_VERIFIED: "Your email address is not verified yet. Sign out, sign in again and enter the code that was sent to it.",
  ALREADY_EXISTS: "There is already an account with this email address. Sign out and sign in the way you did before.",
};
