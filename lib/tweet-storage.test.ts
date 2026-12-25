import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/redis", () => ({
  redis: {
    del: vi.fn(),
    get: vi.fn(),
    set: vi.fn(),
    zadd: vi.fn(),
    zrem: vi.fn(),
  },
}));
vi.mock("@/lib/tweet-realtime", () => ({ publishTweetEvent: vi.fn() }));

import { redis } from "@/lib/redis";
import { publishTweetEvent } from "@/lib/tweet-realtime";
import {
  removeTweetFromStorage,
  updateTweetSaved,
  updateTweetSeen,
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

describe("concurrent delete safety on metadata updates", () => {
  const existing = {
    id: TWEET_ID,
    posters: [{ name: "alice", submittedAt: 1000 }],
    submittedAt: 1000,
    url: `https://twitter.com/i/status/${TWEET_ID}`,
  };

  it("updateTweetSeen uses xx: true and does not emit when deleted mid-request", async () => {
    vi.mocked(redis.get).mockResolvedValue(existing);
    vi.mocked(redis.set).mockResolvedValue(null);

    await expect(updateTweetSeen(TWEET_ID, true)).resolves.toBeNull();

    expect(redis.set).toHaveBeenCalledWith(
      `tweet:meta:${TWEET_ID}`,
      { ...existing, seen: true },
      { xx: true }
    );
    expect(publishTweetEvent).not.toHaveBeenCalled();
  });

  it("updateTweetSaved uses xx: true and does not mutate saved set or emit when deleted mid-request", async () => {
    vi.mocked(redis.get).mockResolvedValue(existing);
    vi.mocked(redis.set).mockResolvedValue(null);

    await expect(updateTweetSaved(TWEET_ID, true)).resolves.toBeNull();

    expect(redis.set).toHaveBeenCalledWith(
      `tweet:meta:${TWEET_ID}`,
      { ...existing, saved: true },
      { xx: true }
    );
    expect(redis.zadd).not.toHaveBeenCalled();
    expect(publishTweetEvent).not.toHaveBeenCalled();
  });
});
