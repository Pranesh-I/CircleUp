import "server-only";
import type { Schemas } from "@/lib/api/client";
import { MAXIMUM_PHOTO_BYTES, PHOTO_TYPES } from "@/lib/photo-upload";

const TYPES: Partial<Record<Schemas["ImageType"], string>> = { IMAGE_TYPE_JPEG: "image/jpeg", IMAGE_TYPE_PNG: "image/png", IMAGE_TYPE_WEBP: "image/webp" };

/** For hints in a form only. Media applies the rules itself. */
export function uploadLimits(rules: Schemas["RuleSet"] | undefined): { types: string[]; maximumBytes: number } {
  const accepted = (rules?.acceptedImageTypes ?? []).flatMap((type) => TYPES[type] ?? []);
  return {
    types: accepted.length ? accepted : [...PHOTO_TYPES],
    maximumBytes: Math.min(Number(rules?.maximumImageBytes ?? MAXIMUM_PHOTO_BYTES), MAXIMUM_PHOTO_BYTES),
  };
}
