import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { redis } from "@/lib/redis";
import { PATCH } from "./route";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/redis", () => ({
  redis: { get: vi.fn(), set: vi.fn(), zadd: vi.fn(), zrem: vi.fn() },
}));
vi.mock("@/lib/tweet-realtime", () => ({ publishTweetEvent: vi.fn() }));

const id = "1234567890123456789";
const original = { id, posters: [], saved: false, seen: true };
const both = { saved: true, seen: false };

function patch(body: { seen?: boolean; saved?: boolean }) {
  return PATCH(
    new NextRequest(`http://localhost/api/tweets/${id}`, {
      body: JSON.stringify(body),
      headers: { "x-api-secret": "test" },
      method: "PATCH",
    }),
    { params: Promise.resolve({ id }) }
  );
}

beforeEach(() => {
  vi.stubEnv("TWEET_API_SECRET", "test");
  vi.resetAllMocks();
  vi.mocked(redis.get).mockResolvedValue(null);
});

afterEach(() => vi.unstubAllEnvs());

it.each([{ seen: false }, { saved: true }])(
  "returns the write after one GET for %j",
  async (body) => {
    vi.mocked(redis.get).mockResolvedValueOnce(original);
    const response = await patch(body);
    expect(redis.get).toHaveBeenCalledTimes(1);
    expect(await response.json()).toEqual({
      metadata: { ...original, ...body },
      success: true,
    });
  }
);

it.each([
  [original, { ...original, seen: false }],
  [null, original],
  [original, null],
])(
  "rereads combined updates when either write succeeds (case %#)",
  async (first, second) => {
    const latest = { ...original, posters: ["concurrent"] };
    vi.mocked(redis.get)
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second)
      .mockResolvedValueOnce(latest);
    const response = await patch(both);
    expect(redis.get).toHaveBeenCalledTimes(3);
    expect(await response.json()).toEqual({ metadata: latest, success: true });
  }
);

it.each([
  [{ seen: false }, 1],
  [{ saved: true }, 1],
  [both, 2],
] as const)("returns 404 without a final GET for %j", async (body, reads) => {
  const response = await patch(body);
  expect(response.status).toBe(404);
  expect(redis.get).toHaveBeenCalledTimes(reads);
});
