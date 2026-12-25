import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { isOrigin, isStorage, limitsOf, photoProblem, typeOf } from "@/photos/rules";
import { PhotoUpload, UploadCancelled, type UploadSteps } from "@/photos/upload";

const input = { contentType: "image/png", byteSize: "3", sha256: "ab", caption: "" };
const network = () => new ApiError(0, "NETWORK", "offline");
const busy = () => new ApiError(503, "UNAVAILABLE", "busy");

let clock: number;
let steps: { [K in keyof UploadSteps]: ReturnType<typeof vi.fn<UploadSteps[K]>> };
beforeEach(() => {
  clock = 0;
  let reservations = 0;
  steps = {
    reserve: vi.fn<UploadSteps["reserve"]>(async () => {
      reservations += 1;
      return { uploadId: `u${reservations}`, upload: { method: "PUT", url: `https://storage.example/${reservations}`, headers: {} } };
    }),
    send: vi.fn<UploadSteps["send"]>(async () => 200), complete: vi.fn<UploadSteps["complete"]>(async () => ({})), abort: vi.fn<UploadSteps["abort"]>(async () => ({})),
    wait: vi.fn<UploadSteps["wait"]>(async () => {}), now: vi.fn<UploadSteps["now"]>(() => clock),
  };
});
const run = (one: PhotoUpload) => one.run(() => {});
const upload = () => new PhotoUpload(steps, input);

describe("one upload", () => {
  it("reserves, sends and completes", async () => {
    const stages: string[] = [];
    await upload().run((stage) => stages.push(stage));
    expect(stages).toEqual(["reserving", "sending", "checking"]);
    expect(steps.reserve).toHaveBeenCalledWith(input);
    expect(steps.complete.mock.calls).toEqual([["u1"]]);
    expect(steps.abort).not.toHaveBeenCalled();
  });

  it("asks for one new link when the first has expired, and not for a third", async () => {
    steps.send.mockResolvedValueOnce(403);
    await run(upload());
    expect(steps.complete.mock.calls).toEqual([["u2"]]);
    steps.send.mockResolvedValue(403);
    await expect(run(upload())).rejects.toMatchObject({ reason: "UPLOAD_REFUSED" });
    expect(steps.abort.mock.calls).toEqual([["u1"], ["u3"], ["u4"]]);
  });

  it("continues with the same reservation after a lost connection, also if the photo had arrived", async () => {
    steps.send.mockRejectedValueOnce(network()).mockResolvedValueOnce(412);
    const one = upload();
    await expect(run(one)).rejects.toMatchObject({ reason: "NETWORK" });
    expect(steps.abort).not.toHaveBeenCalled();
    await run(one);
    expect(steps.reserve).toHaveBeenCalledTimes(1);
    expect(steps.complete.mock.calls).toEqual([["u1"]]);
  });

  it("does not try a link that must have expired meanwhile", async () => {
    steps.send.mockRejectedValueOnce(network());
    const one = upload();
    await expect(run(one)).rejects.toThrow();
    clock = 15 * 60_000;
    await run(one);
    expect(steps.abort.mock.calls).toEqual([["u1"]]);
    expect(steps.send.mock.lastCall![0].url).toBe("https://storage.example/2");
  });

  it("waits while Media is busy, then continues without sending the photo again", async () => {
    steps.complete.mockRejectedValue(busy());
    const one = upload();
    await expect(run(one)).rejects.toMatchObject({ status: 503 });
    expect(steps.wait.mock.calls).toEqual([[1000], [2000], [4000], [8000]]);
    steps.complete.mockResolvedValue({});
    await run(one);
    expect(steps.send).toHaveBeenCalledTimes(1);
  });

  it.each([[422, "UNSUPPORTED_IMAGE_TYPE"], [429, "STORAGE_QUOTA_EXCEEDED"], [403, "NOT_A_MEMBER"]])("gives the space back after the refusal %i %s", async (status, reason) => {
    steps.complete.mockRejectedValue(new ApiError(status, reason, "no"));
    steps.abort.mockRejectedValue(network()); // Does not hide the refusal.
    await expect(run(upload())).rejects.toMatchObject({ reason });
    expect(steps.abort.mock.calls).toEqual([["u1"]]);
  });

  it("gives the space back when it is cancelled, while sending and after a failure", async () => {
    const one = upload();
    steps.send.mockImplementationOnce(async () => { one.cancel(); throw network(); });
    await expect(run(one)).rejects.toBeInstanceOf(UploadCancelled);
    const two = upload();
    steps.send.mockRejectedValueOnce(network());
    await expect(run(two)).rejects.toThrow("offline");
    two.cancel();
    expect(steps.abort.mock.calls).toEqual([["u1"], ["u2"]]);
    expect(steps.complete).not.toHaveBeenCalled();
  });
});

describe("what the phone checks", () => {
  const limits = { types: ["image/jpeg", "image/png", "image/webp"], bytes: 10_000_000 };

  it.each([
    [[0xff, 0xd8, 0xff, 0xe1], "image/jpeg"], [[0x89, ...Buffer.from("PNG\r\n\x1a\n")], "image/png"], [[...Buffer.from("RIFF\x10\x00\x00\x00WEBP", "latin1")], "image/webp"],
    [[...Buffer.from("\x00\x00\x00\x18ftypheic", "latin1")], undefined], [[...Buffer.from("RIFF\x10\x00\x00\x00WAVE", "latin1")], undefined], [[...Buffer.from("GIF89a")], undefined], [[], undefined],
  ])("reads the type from the file itself: %j", (start, type) => expect(typeOf(new Uint8Array(start))).toBe(type));

  it("explains a wrong type and a wrong size", () => {
    expect(photoProblem({ type: "image/png", size: 10_000_000 }, limits)).toBeUndefined();
    expect(photoProblem({ type: "image/png", size: 10_000_001 }, limits)).toBe("This file has 10,000,001 bytes. The most is 10,000,000.");
    expect(photoProblem({ type: "image/png", size: 0 }, limits)).toBe("This file is empty.");
    expect(photoProblem({ size: 5 }, limits)).toBe("Choose a JPEG, PNG or WebP picture.");
    expect(photoProblem({ type: "image/webp", size: 5 }, { ...limits, types: ["image/jpeg"] })).toBe("Choose a JPEG picture.");
  });

  it("follows the group's rules, but never above the approved size", () => {
    expect(limitsOf(undefined)).toEqual(limits);
    expect(limitsOf({ acceptedImageTypes: ["IMAGE_TYPE_JPEG"], maximumImageBytes: "5000" } as never)).toEqual({ types: ["image/jpeg"], bytes: 5000 });
    expect(limitsOf({ acceptedImageTypes: [], maximumImageBytes: "99000000" } as never)).toEqual(limits);
  });

  it.each([
    ["http://localhost:9480", true], ["http://127.0.0.1:9480", true], ["https://photos.example.com", true], ["", false], ["http://photos.example.com", false],
    ["https://photos.example.com/", false], ["https://a@photos.example.com", false], ["http://localhost.evil.test:9480", false], ["https://photos.example.com?x", false],
  ])("%j may be configured: %s", (origin, isIt) => expect(isOrigin(origin)).toBe(isIt));

  it.each([
    ["http://localhost:9480/circleup-media/incoming/1?X-Amz-Signature=a", true], ["http://localhost:9481/x", false], ["http://localhost:94800/x", false], ["http://localhost:9480@evil.test/x", false],
    ["http://localhost:9480.evil.test/x", false], ["https://localhost:9480/x", false], ["http://evil.test/http://localhost:9480/", false], ["http://localhost:9480", false],
  ])("%s leads to the storage: %s", (url, isIt) => expect(isStorage(url, "http://localhost:9480")).toBe(isIt));

  it("trusts no address without a configured storage", () => expect(isStorage("/x", "")).toBe(false));
});
