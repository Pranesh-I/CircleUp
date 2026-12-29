/**
 * Every signed token of the fakes starts like this: it is the coded beginning of `{"alg":"`. Tests look for it wherever a token must not be.
 * Only "eyJ" would be too short: Next puts random letters into addresses, and those can contain it.
 */
export const TOKEN_START = "eyJhbGciOi";

/** So that a search for the start cannot miss a token because the fake makes them differently. */
export function checkedToken(token: string): string {
  if (!token.startsWith(TOKEN_START)) throw new Error("A token of the fakes has an unexpected start. The tests would not find it");
  return token;
}
