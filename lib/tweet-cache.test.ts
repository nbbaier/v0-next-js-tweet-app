import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/redis", () => ({
  redis: { del: vi.fn(), mget: vi.fn(), set: vi.fn() },
}));

import { redis } from "@/lib/redis";
import { deleteCachedTweet, setCachedTweet } from "@/lib/tweet-cache";

const TWEET_ID = "1234567890123456789";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("setCachedTweet", () => {
  it("stores the tweet without an expiry", async () => {
    const data = { id: TWEET_ID, submittedBy: ["someone"] };

    await setCachedTweet(TWEET_ID, data);

    expect(redis.set).toHaveBeenCalledExactlyOnceWith(
      `tweet:${TWEET_ID}`,
      data
    );
  });
});

describe("deleteCachedTweet", () => {
  it("deletes the tweet's cache key", async () => {
    await deleteCachedTweet(TWEET_ID);

    expect(redis.del).toHaveBeenCalledExactlyOnceWith(`tweet:${TWEET_ID}`);
  });
});
