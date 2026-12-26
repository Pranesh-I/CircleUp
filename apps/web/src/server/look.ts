import "server-only";
import { cookies } from "next/headers";
import { inOrder, LOOK_COOKIE, ORDER_COOKIE, readLook } from "@/lib/look";

export const currentLook = async () => readLook((await cookies()).get(LOOK_COOKIE)?.value);
export const inMyOrder = async <Group extends { groupId: string }>(groups: Group[]) => inOrder(groups, (await cookies()).get(ORDER_COOKIE)?.value);
