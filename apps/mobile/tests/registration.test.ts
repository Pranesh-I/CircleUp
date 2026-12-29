import { describe, expect, it, vi } from "vitest";
import { Registration, type Ports, type Registered } from "@/push/registration";

const ports = (over: Partial<Ports> = {}, kept: { last?: Registered } = {}) => ({
  recall: vi.fn<Ports["recall"]>(over.recall ?? (async () => kept.last)),
  remember: vi.fn<Ports["remember"]>(over.remember ?? (async (registered) => { kept.last = registered; })),
  token: vi.fn<Ports["token"]>(async () => "token-1"),
  forgetToken: vi.fn<Ports["forgetToken"]>(over.forgetToken ?? (async () => undefined)),
  register: vi.fn<Ports["register"]>(over.register ?? (async (token) => `device-of-${token}`)),
  unregister: vi.fn<Ports["unregister"]>(over.unregister ?? (async () => undefined)),
});

describe("registration for push messages", () => {
  it("registers the same address again each time, because the server may have forgotten it", async () => {
    const phone = ports();
    const registration = new Registration(phone);
    await registration.start();
    await registration.start();
    expect(phone.register.mock.calls).toEqual([["token-1"], ["token-1"]]);
    phone.token.mockResolvedValue("token-2");
    await registration.start();
    expect(phone.register).toHaveBeenLastCalledWith("token-2");
  });

  it("does not ask for an address that Firebase has just reported", async () => {
    const phone = ports();
    const registration = new Registration(phone);
    // As on the phone: asking also reports the address.
    phone.token.mockImplementation(async () => { void registration.start("token-1"); return "token-1"; });
    await registration.start();
    await registration.start("token-1");
    expect(phone.token).toHaveBeenCalledOnce();
    expect(phone.register).toHaveBeenCalledOnce();
  });

  it("asks for a new address when the server has removed the phone, also after a restart", async () => {
    const kept: { last?: Registered } = { last: { token: "token-1", deviceId: "removed" } };
    const phone = ports({}, kept);
    const registration = new Registration(phone);
    phone.forgetToken.mockImplementation(async () => { phone.token.mockResolvedValue("token-2"); });
    await registration.start();
    expect(phone.forgetToken).toHaveBeenCalledOnce();
    expect(phone.unregister).toHaveBeenCalledWith("device-of-token-1");
    expect(kept.last).toEqual({ token: "token-2", deviceId: "device-of-token-2" });
    // Firebase's late reports of both addresses change nothing.
    await registration.start("token-1");
    await registration.start("token-2");
    await registration.start();
    expect(phone.register.mock.calls).toEqual([["token-1"], ["token-2"], ["token-2"]]);
    expect(phone.forgetToken).toHaveBeenCalledOnce();
  });

  it("registers even if the phone's storage fails", async () => {
    const broken = async () => { throw new Error("storage"); };
    const phone = ports({ recall: broken, remember: broken });
    await new Registration(phone).start();
    expect(phone.register).toHaveBeenCalledOnce();
  });

  it("tries again after a failure", async () => {
    const phone = ports();
    phone.register.mockRejectedValueOnce(new Error("offline"));
    const registration = new Registration(phone);
    await expect(registration.start()).rejects.toThrow("offline");
    await registration.start();
    expect(phone.register).toHaveBeenCalledTimes(2);
  });

  it("removes the phone at sign-out, and registers the next person", async () => {
    const phone = ports();
    const registration = new Registration(phone);
    await registration.start();
    await registration.stop();
    expect(phone.unregister).toHaveBeenCalledWith("device-of-token-1");
    expect(phone.forgetToken).toHaveBeenCalledOnce();
    await registration.start();
    expect(phone.register).toHaveBeenCalledTimes(2);
  });

  it("signs out without a network, and forgets the address even if it was never registered", async () => {
    const phone = ports({ unregister: async () => { throw new Error("offline"); }, forgetToken: async () => { throw new Error("offline"); } });
    const registration = new Registration(phone);
    await registration.stop();
    await registration.start();
    await registration.stop();
    expect(phone.forgetToken).toHaveBeenCalledTimes(2);
  });

  it("removes a phone whose registration was still running at sign-out", async () => {
    let answer = (_: string) => {};
    const phone = ports({ register: () => new Promise<string>((resolve) => { answer = resolve; }) });
    const registration = new Registration(phone);
    const start = registration.start();
    const stop = registration.stop();
    await vi.waitFor(() => expect(phone.register).toHaveBeenCalled());
    answer("late");
    await Promise.all([start, stop]);
    expect(phone.unregister).toHaveBeenCalledWith("late");
  });
});
