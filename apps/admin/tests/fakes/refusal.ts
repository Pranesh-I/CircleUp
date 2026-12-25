/** An answer of the gateway that is not a success. */
export class Refusal extends Error {
  readonly status: number;
  readonly reason: string;
  constructor(status: number, reason: string, message = "Refused") {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}
export const invalid = (message: string) => new Refusal(400, "INVALID_ARGUMENT", message);
