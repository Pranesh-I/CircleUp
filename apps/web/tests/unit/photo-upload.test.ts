import { beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { PhotoUpload, photoProblem, sha256Hex, UploadCancelled, type UploadSteps } from "@/lib/photo-upload";

const input = { contentType: "image/png", byteSize: "3", sha256: "ab", caption: "" };
const bytes = new Uint8Array([1, 2, 3]).buffer;
const network = () => new ApiError(0, "NETWORK", "offline");
const busy = () => new ApiError(503, "UNAVAILABLE", "busy");

let clock: number;
let reservations: number;
let steps: { [K in keyof UploadSteps]: ReturnType<typeof vi.fn<UploadSteps[K]>> };
beforeEach(() => {
  clock = 0;
  reservations = 0;
  steps = {
    reserve: vi.fn<UploadSteps["reserve"]>(async () => {
      reservations += 1;
      return { uploadId: `u${reservations}`, upload: { method: "PUT", url: `https://storage.example/${reservations}`, headers: {} } };
    }),
    send: vi.fn<UploadSteps["send"]>(async () => 200),
    complete: vi.fn<UploadSteps["complete"]>(async () => ({})),
    abort: vi.fn<UploadSteps["abort"]>(async () => ({})),
    wait: vi.fn<UploadSteps["wait"]>(async () => {}),
    now: vi.fn<UploadSteps["now"]>(() => clock),
  };
});
const upload = () => new PhotoUpload(steps, input, bytes);
const run = (one: PhotoUpload) => one.run(() => {});

it("reserves, sends and completes", async () => {
  const stages: string[] = [];
  await upload().run((stage) => stages.push(stage));
  expect(stages).toEqual(["reserving", "sending", "checking"]);
  expect(steps.reserve).toHaveBeenCalledWith(input);
  expect(steps.complete.mock.calls).toEqual([["u1"]]);
  expect(steps.abort).not.toHaveBeenCalled();
});

it("asks for one new link when the first has expired", async () => {
  steps.send.mockResolvedValueOnce(403);
  await run(upload());
  expect(steps.abort.mock.calls).toEqual([["u1"]]);
  expect(steps.complete.mock.calls).toEqual([["u2"]]);
});

it("gives up when storage refuses the new link too, and holds no space", async () => {
  steps.send.mockResolvedValue(403);
  await expect(run(upload())).rejects.toMatchObject({ reason: "UPLOAD_REFUSED" });
  expect(steps.reserve).toHaveBeenCalledTimes(2);
  expect(steps.abort.mock.calls).toEqual([["u1"], ["u2"]]);
});

it("sends again with the same reservation after a lost connection", async () => {
  steps.send.mockRejectedValueOnce(network());
  const one = upload();
  await expect(run(one)).rejects.toMatchObject({ reason: "NETWORK" });
  expect(steps.abort).not.toHaveBeenCalled();
  await run(one);
  expect(steps.reserve).toHaveBeenCalledTimes(1);
  expect(steps.complete.mock.calls).toEqual([["u1"]]);
});

it("goes on when the lost attempt had arrived after all", async () => {
  steps.send.mockRejectedValueOnce(network()).mockResolvedValueOnce(412);
  const one = upload();
  await expect(run(one)).rejects.toThrow();
  await run(one);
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

it("waits while Media is busy", async () => {
  steps.complete.mockRejectedValueOnce(busy()).mockRejectedValueOnce(busy());
  await run(upload());
  expect(steps.wait.mock.calls).toEqual([[1000], [2000]]);
  expect(steps.send).toHaveBeenCalledTimes(1);
});

it("stops asking after a while, and continues without sending the photo again", async () => {
  steps.complete.mockRejectedValue(busy());
  const one = upload();
  await expect(run(one)).rejects.toMatchObject({ status: 503 });
  expect(steps.complete).toHaveBeenCalledTimes(5);
  expect(steps.abort).not.toHaveBeenCalled();
  steps.complete.mockResolvedValue({});
  await run(one);
  expect(steps.send).toHaveBeenCalledTimes(1);
});

it.each([[422, "UNSUPPORTED_IMAGE_TYPE"], [429, "STORAGE_QUOTA_EXCEEDED"], [403, "NOT_A_MEMBER"]])("gives the space back after the refusal %i %s", async (status, reason) => {
  steps.complete.mockRejectedValue(new ApiError(status, reason, "no"));
  steps.abort.mockRejectedValue(network()); // Does not hide the refusal.
  await expect(run(upload())).rejects.toMatchObject({ reason });
  expect(steps.complete).toHaveBeenCalledTimes(1);
  expect(steps.abort.mock.calls).toEqual([["u1"]]);
});

it("holds nothing when there is no space", async () => {
  steps.reserve.mockRejectedValue(new ApiError(429, "STORAGE_QUOTA_EXCEEDED", "full"));
  await expect(run(upload())).rejects.toMatchObject({ reason: "STORAGE_QUOTA_EXCEEDED" });
  expect(steps.send).not.toHaveBeenCalled();
  expect(steps.abort).not.toHaveBeenCalled();
});

it("gives the space back when it is cancelled while sending", async () => {
  const one = upload();
  steps.send.mockImplementationOnce(async () => { one.cancel(); throw network(); });
  await expect(run(one)).rejects.toBeInstanceOf(UploadCancelled);
  expect(steps.abort.mock.calls).toEqual([["u1"]]);
  expect(steps.complete).not.toHaveBeenCalled();
});

it("checks what the form can know", () => {
  const limits = { types: ["image/jpeg", "image/png", "image/webp"], bytes: 10_000_000 };
  expect(photoProblem({ type: "image/png", size: 10_000_000 }, limits)).toBeUndefined();
  expect(photoProblem({ type: "image/png", size: 10_000_001 }, limits)).toBe("This file has 10,000,001 bytes. The most is 10,000,000.");
  expect(photoProblem({ type: "image/png", size: 0 }, limits)).toBe("This file is empty.");
  expect(photoProblem({ type: "image/heic", size: 5 }, limits)).toBe("Choose a JPEG, PNG or WebP picture.");
  expect(photoProblem({ type: "image/webp", size: 5 }, { ...limits, types: ["image/jpeg"] })).toBe("Choose a JPEG picture.");
});

it("computes the checksum in the API's format", async () => {
  expect(await sha256Hex(new TextEncoder().encode("abc").buffer)).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});
