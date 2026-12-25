/** A failed API call. Branch on `reason`; see docs/api-contracts.md. */
export class ApiError extends Error {
  readonly status: number;
  readonly reason: string;
  readonly requestId: string;

  constructor(status: number, reason: string, message: string, requestId = "") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.reason = reason;
    this.requestId = requestId;
  }

  /** The request may have taken effect, so a repeat must carry the same idempotency key. */
  get isAmbiguous(): boolean {
    return this.status === 0 || this.status >= 500;
  }
}

/** The gateway's error format. Anything else came from something in between. */
export function toApiError(status: number, body: unknown, requestId = ""): ApiError {
  const error = (body as { error?: Record<string, unknown> } | undefined)?.error;
  if (typeof error?.reason === "string" && typeof error.message === "string") {
    const id = typeof error.requestId === "string" && error.requestId ? error.requestId : requestId;
    return new ApiError(status, error.reason, error.message, id);
  }
  return new ApiError(status, status >= 500 ? "UNAVAILABLE" : "UNKNOWN", "Request failed", requestId);
}

const MESSAGES: Record<string, string> = {
  NETWORK: "We could not reach CircleUp. Check your connection and try again.",
  UNAVAILABLE: "CircleUp is temporarily unavailable. Try again in a moment.",
  DEADLINE_EXCEEDED: "That took too long. Try again.",
  INTERNAL: "Something went wrong on our side. Try again.",
  NOT_IMPLEMENTED: "This is not available yet.",
  SESSION_EXPIRED: "Your session ended. Sign in again to continue.",
  UNAUTHENTICATED: "Your session ended. Sign in again to continue.",
  CSRF_REJECTED: "This page is out of date. Reload it and try again.",
  PERMISSION_DENIED: "You are not allowed to do that.",
  NOT_FOUND: "We could not find that, or you no longer have access to it.",
  RESOURCE_EXHAUSTED: "Too many attempts. Wait a moment and try again.",
  ACCOUNT_NOT_REGISTERED: "Finish setting up your account first.",
  ACCOUNT_NOT_ACTIVE: "This account is not active.",
  AGE_NOT_ELIGIBLE: "You do not meet the age requirement.",
  CONTACT_NOT_VERIFIED: "Verify your email or phone number first.",
  INVITATION_INVALID: "This invitation is not valid. It may have been withdrawn, or already used.",
  INVITATION_EXPIRED: "This invitation has expired. Ask for a new one.",
  NOT_A_MEMBER: "You are not a member of this group.",
  GROUP_FULL: "This group is full.",
  GROUP_NOT_ACTIVE: "This group is not accepting changes right now.",
  OWNER_MUST_TRANSFER: "You own this group and it has other members. Make another member the owner first.",
  FEATURE_DISABLED: "This feature is switched off for this group.",
  STORAGE_QUOTA_EXCEEDED: "The photo storage of this group is full.",
  STALE_VERSION: "This was changed in the meantime. Reload the page to see the current version.",
  CURRENCY_MISMATCH: "This group keeps its expenses in another currency.",
  SPLIT_MISMATCH: "The shares do not add up to the whole amount.",
  SETTLEMENT_NOT_PENDING: "This payment was already confirmed, rejected or cancelled.",
  SELF_CONFIRMATION: "The other person has to answer this.",
  EVENT_NOT_OPEN: "This event was cancelled, has started or is over. Reload the page to see its current state.",
  CALL_ENDED: "This call has ended.",
  CALL_FULL: "This call is full. Somebody has to leave before you can join.",
  CALL_NOT_CONNECTED: "We could not connect you to the call. Check your connection and try again.",
  CALL_SERVER_UNKNOWN: "Calls are not set up correctly here, so you were not connected. Contact support.",
  CONSENT_REQUIRED: "Agree to share your location first.",
  SHARING_ENDED: "Sharing has ended.",
  REGION_UNKNOWN: "We could not determine the region for this action. Contact support.",
  IDEMPOTENCY_KEY_REUSED: "This was already submitted with different details. Reload the page and check before trying again.",
};

/** Text for a person. Unknown reasons fall back to the message the API sent. */
export function describeError(error: unknown): string {
  if (!(error instanceof ApiError)) return MESSAGES.INTERNAL!;
  return MESSAGES[error.reason] ?? (error.status >= 500 ? MESSAGES.UNAVAILABLE! : error.message);
}
