import "server-only";
import { cookies } from "next/headers";
import { LOOK_COOKIE, readLook } from "@/lib/look";

export const currentLook = async () => readLook((await cookies()).get(LOOK_COOKIE)?.value);
