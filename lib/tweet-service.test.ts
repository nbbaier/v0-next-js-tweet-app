import type { Tweet } from "react-tweet/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/fxtwitter", () => ({ fetchTweet: vi.fn() }));
vi.mock("@/lib/tweet-cache", () => ({
  getCachedTweets: vi.fn(),
  setCachedTweet: vi.fn(),
}));
vi.mock("@/lib/tweet-storage", () => ({
  getSavedTweetIdsFromStorage: vi.fn(),
  getTweetIdsFromStorage: vi.fn(),
  getTweetMetadataBatch: vi.fn(),
  removeTweetFromStorage: vi.fn(),
}));

import { fetchTweet } from "@/lib/fxtwitter";
import { getCachedTweets, setCachedTweet } from "@/lib/tweet-cache";
import { fetchTweetsWithCache } from "@/lib/tweet-service";
import {
  getTweetMetadataBatch,
  removeTweetFromStorage,
} from "@/lib/tweet-storage";

function makeTweet(id: string): Tweet {
  return {
    display_text_range: [0, 8],
    entities: { hashtags: [], symbols: [], urls: [], user_mentions: [] },
    id_str: id,
    text: `tweet ${id}`,
  } as unknown as Tweet;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.mocked(getCachedTweets).mockImplementation(async (ids) =>
    ids.map(() => null)
  );
  vi.mocked(getTweetMetadataBatch).mockImplementation(async (ids) =>
    ids.map((id) => ({
      id,
      posters: [{ name: "someone", submittedAt: 1000 }],
      submittedAt: 1000,
      url: `https://twitter.com/i/status/${id}`,
    }))
  );
});

describe("fetchTweetsWithCache", () => {
  it("keeps restricted tweets, flagged and uncached, and never removes them", async () => {
    vi.mocked(fetchTweet).mockImplementation(async (id) =>
      id === "private" ? { restricted: true } : { data: makeTweet(id) }
    );

    const tweets = await fetchTweetsWithCache(["public", "private"]);

    expect(tweets.map((tweet) => tweet.id)).toEqual(["public", "private"]);
    expect(tweets[0].restricted).toBeUndefined();
    expect(tweets[1]).toMatchObject({
      content: undefined,
      restricted: true,
      submittedBy: ["someone"],
    });
    expect(setCachedTweet).toHaveBeenCalledTimes(1);
    expect(vi.mocked(setCachedTweet).mock.calls[0][0]).toBe("public");
    expect(removeTweetFromStorage).not.toHaveBeenCalled();
  });

  it("drops tweets whose fetch failed without removing them", async () => {
    vi.mocked(fetchTweet).mockRejectedValue(new Error("boom"));

    await expect(fetchTweetsWithCache(["a"])).resolves.toEqual([]);
    expect(removeTweetFromStorage).not.toHaveBeenCalled();
  });

  it("removes tombstoned tweets from storage", async () => {
    vi.mocked(fetchTweet).mockResolvedValue({ tombstone: true });

    await expect(fetchTweetsWithCache(["gone"])).resolves.toEqual([]);
    expect(removeTweetFromStorage).toHaveBeenCalledExactlyOnceWith("gone");
  });
});
