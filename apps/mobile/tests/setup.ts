import { vi } from "vitest";

vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
