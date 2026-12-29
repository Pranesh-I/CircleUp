import type { Schemas } from "@/lib/api/client";

/** Approved maximum for one photo. A group's own rules can only be stricter. */
export const MAXIMUM_PHOTO_BYTES = 10_000_000;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/**
 * The caption of a picture that was added as the photo or banner of a group. It says that the picture does not belong into the album. The same text as in apps/web/src/lib/photo-upload.ts.
 */
export const GROUP_PICTURE = "circleup:group-picture";
/** The server's limit. */
export const CAPTION_LENGTH = 500;
export const FOLDER_LENGTH = 60;
/** What somebody wrote. It can never be the mark above, which would hide the photo. */
export const captionOf = (text: string) => (text.trim() === GROUP_PICTURE ? "" : text.trim());
export interface Limits { types: string[]; bytes: number }

const TYPES: Partial<Record<Schemas["ImageType"], string>> = { IMAGE_TYPE_JPEG: "image/jpeg", IMAGE_TYPE_PNG: "image/png", IMAGE_TYPE_WEBP: "image/webp" };

/** For an early answer only. Media applies the rules itself. */
export function limitsOf(rules: Schemas["RuleSet"] | undefined): Limits {
  const accepted = (rules?.acceptedImageTypes ?? []).flatMap((type) => TYPES[type] ?? []);
  return { types: accepted.length ? accepted : [...PHOTO_TYPES], bytes: Math.min(Number(rules?.maximumImageBytes ?? MAXIMUM_PHOTO_BYTES), MAXIMUM_PHOTO_BYTES) };
}

/** What the first 12 bytes say. Names and what other apps claim are not reliable. */
export function typeOf(start: Uint8Array): string | undefined {
  const text = (from: number, to: number) => String.fromCharCode(...start.slice(from, to));
  if (start[0] === 0xff && start[1] === 0xd8 && start[2] === 0xff) return "image/jpeg";
  if (start[0] === 0x89 && text(1, 8) === "PNG\r\n\x1a\n") return "image/png";
  return text(0, 4) === "RIFF" && text(8, 12) === "WEBP" ? "image/webp" : undefined;
}

/** What the phone can know. What the file really is, storage and Media find out. */
export function photoProblem(file: { type?: string; size: number }, limits: Limits): string | undefined {
  if (file.size === 0) return "This file is empty.";
  if (!file.type || !limits.types.includes(file.type)) {
    const names = limits.types.map((type) => ({ "image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WebP" })[type] ?? type);
    return `Choose a ${names.join(", ").replace(/, ([^,]*)$/, " or $1")} picture.`;
  }
  // The exact number: rounded, a file just above the limit would seem to fit.
  const exact = (bytes: number) => new Intl.NumberFormat("en-GB").format(bytes);
  return file.size > limits.bytes ? `This file has ${exact(file.size)} bytes. The most is ${exact(limits.bytes)}.` : undefined;
}

/** Scheme, host and port, and nothing else. Without TLS only over the USB cable. */
export const isOrigin = (text: string) => /^(https:\/\/[^/\\?#@\s]+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/.test(text);

/** Signed addresses lead to the configured storage only. */
export const isStorage = (url: string, origin: string) => isOrigin(origin) && url.startsWith(`${origin}/`);

/** Better explanations for photos than the general ones, by reason. */
export const MESSAGES: Record<string, string> = {
  STORAGE_QUOTA_EXCEEDED: "There is not enough space left in this group for this photo.",
  FILE_TOO_LARGE: "This photo is larger than the group allows.",
  UNSUPPORTED_IMAGE_TYPE: "This file is not a complete JPEG, PNG or WebP picture, is animated, or has too many pixels. Choose another one.",
  UPLOAD_MISMATCH: "The photo did not arrive as it was sent. Try again.",
  FAILED_PRECONDITION: "This upload took too long and has ended. Try again.",
  NOT_FOUND: "This upload has ended, or its folder was deleted. Go back to the photos and try again.",
  UPLOAD_REFUSED: "The photo storage refused this photo. Try again later.",
  STORAGE_UNKNOWN: "Photos are not set up correctly here, so nothing was sent. Contact support.",
  FEATURE_DISABLED: "Photos are switched off for this group.",
  GROUP_NOT_ACTIVE: "Photos can be added while the group is active.",
  NOT_A_MEMBER: "You are no longer a member of this group, so the photo was not added.",
};
