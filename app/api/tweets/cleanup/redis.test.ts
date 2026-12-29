import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET } from "./route";

const redis = vi.hoisted(() => ({
  del: vi.fn(),
  mget: vi.fn(),
  zrange: vi.fn(),
  zrem: vi.fn(),
}));
vi.mock("@/lib/redis", () => ({ redis }));
vi.mock("@/lib/tweet-realtime", () => ({ publishTweetEvent: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const SECRET = "test-secret";

function cleanupRequest(query = "") {
  return new NextRequest(`http://localhost/api/tweets/cleanup${query}`, {
    headers: { "x-api-secret": SECRET },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("TWEET_API_SECRET", SECRET);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each([
  ["GET", GET, ""],
  ["GET preview", GET, "?preview=true"],
  ["DELETE", DELETE, ""],
  ["DELETE preview", DELETE, "?preview=true"],
])("%s /api/tweets/cleanup when Redis can't be read", (_, handler, query) => {
  it("returns 500 if the tweet IDs can't be read", async () => {
    redis.zrange.mockRejectedValue(new Error("redis unavailable"));

    const response = await handler(cleanupRequest(query));

    expect(response.status).toBe(500);
    expect(redis.zrem).not.toHaveBeenCalled();
  });

  it("returns 500 if the metadata can't be read", async () => {
    redis.zrange.mockResolvedValue(["1"]);
    redis.mget.mockRejectedValue(new Error("redis unavailable"));

    const response = await handler(cleanupRequest(query));

    expect(response.status).toBe(500);
    expect(redis.zrem).not.toHaveBeenCalled();
  });
});

it("still succeeds when there is nothing to clean up", async () => {
  redis.zrange.mockResolvedValue([]);

  const response = await GET(cleanupRequest());

  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    deletedCount: 0,
    success: true,
  });
});
