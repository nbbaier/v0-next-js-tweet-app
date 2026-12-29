import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/redis", () => ({
  redis: { del: vi.fn(), mget: vi.fn(), zrange: vi.fn(), zrem: vi.fn() },
}));
vi.mock("@/lib/tweet-realtime", () => ({ publishTweetEvent: vi.fn() }));

import { redis } from "@/lib/redis";
import { publishTweetEvent } from "@/lib/tweet-realtime";
import {
  getSavedTweetIdsFromStorage,
  getTweetIdsFromStorage,
  getTweetMetadataBatch,
  removeTweetFromStorage,
} from "@/lib/tweet-storage";

const TWEET_ID = "1234567890123456789";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("removeTweetFromStorage", () => {
  it("removes the tweet's list entries, metadata and cached content", async () => {
    vi.mocked(redis.zrem).mockResolvedValue(1);

    await expect(removeTweetFromStorage(TWEET_ID)).resolves.toBe(true);

    expect(redis.zrem).toHaveBeenCalledWith("tweets:list", TWEET_ID);
    expect(redis.zrem).toHaveBeenCalledWith("tweets:saved", TWEET_ID);
    expect(redis.del).toHaveBeenCalledWith(`tweet:meta:${TWEET_ID}`);
    expect(redis.del).toHaveBeenCalledWith(`tweet:${TWEET_ID}`);
    expect(publishTweetEvent).toHaveBeenCalledWith("tweet.removed", {
      id: TWEET_ID,
    });
  });

  it("still clears cached content when the tweet was only saved", async () => {
    vi.mocked(redis.zrem).mockResolvedValue(0);

    await expect(removeTweetFromStorage(TWEET_ID)).resolves.toBe(false);

    expect(redis.del).toHaveBeenCalledWith(`tweet:${TWEET_ID}`);
    expect(publishTweetEvent).not.toHaveBeenCalled();
  });
});

describe("reads when Redis is unavailable", () => {
  it("fall back to empty results by default, so the feed still renders", async () => {
    vi.mocked(redis.zrange).mockRejectedValue(new Error("redis unavailable"));
    vi.mocked(redis.mget).mockRejectedValue(new Error("redis unavailable"));

    await expect(getTweetIdsFromStorage()).resolves.toEqual([]);
    await expect(getSavedTweetIdsFromStorage()).resolves.toEqual([]);
    await expect(getTweetMetadataBatch(["a", "b"])).resolves.toEqual([
      null,
      null,
    ]);
  });
});
