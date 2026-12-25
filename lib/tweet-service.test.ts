import type { Tweet } from "react-tweet/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/fxtwitter", () => ({ fetchTweet: vi.fn() }));
vi.mock("@/lib/tweet-cache", () => ({
  getCachedTweets: vi.fn(),
  setCachedTweet: vi.fn(),
}));
vi.mock("@/lib/tweet-realtime", () => ({ publishTweetEvent: vi.fn() }));
vi.mock("@/lib/tweet-storage", () => ({
  addTweetToStorage: vi.fn(),
  getSavedTweetIdsFromStorage: vi.fn(),
  getTweetIdsFromStorage: vi.fn(),
  getTweetMetadataBatch: vi.fn(),
  removeTweetFromStorage: vi.fn(),
}));

import { fetchTweet } from "@/lib/fxtwitter";
import { getCachedTweets, setCachedTweet } from "@/lib/tweet-cache";
import { publishTweetEvent } from "@/lib/tweet-realtime";
import { addTweet, fetchTweetsWithCache } from "@/lib/tweet-service";
import {
  addTweetToStorage,
  getTweetMetadataBatch,
  removeTweetFromStorage,
} from "@/lib/tweet-storage";

function makeMetadata(id: string) {
  return {
    id,
    posters: [{ name: "someone", submittedAt: 1000 }],
    submittedAt: 1000,
    url: `https://twitter.com/i/status/${id}`,
  };
}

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
    ids.map((id) => makeMetadata(id))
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

  it("performs bulk cache and metadata lookups (2 calls total, not 2N)", async () => {
    const ids = ["1", "2", "3", "4", "5"];
    vi.mocked(getCachedTweets).mockResolvedValue(
      ids.map((id) => ({
        content: makeTweet(id),
        id,
        submittedAt: 1000,
        submittedBy: ["someone"],
      }))
    );

    const tweets = await fetchTweetsWithCache(ids);

    expect(tweets).toHaveLength(5);
    expect(getCachedTweets).toHaveBeenCalledExactlyOnceWith(ids);
    expect(getTweetMetadataBatch).toHaveBeenCalledExactlyOnceWith(ids);
    expect(fetchTweet).not.toHaveBeenCalled();
  });
});

describe("addTweet", () => {
  it("publishes a new tweet with its content", async () => {
    vi.mocked(addTweetToStorage).mockResolvedValue({
      change: "added",
      metadata: makeMetadata("new"),
    });
    vi.mocked(fetchTweet).mockResolvedValue({ data: makeTweet("new") });

    await expect(addTweet("new", "someone")).resolves.toEqual(
      makeMetadata("new")
    );

    expect(addTweetToStorage).toHaveBeenCalledExactlyOnceWith("new", "someone");
    expect(publishTweetEvent).toHaveBeenCalledExactlyOnceWith("tweet.added", {
      tweet: expect.objectContaining({
        content: expect.objectContaining({ id_str: "new" }),
        id: "new",
        submittedAt: 1000,
        submittedBy: ["someone"],
      }),
    });
    expect(setCachedTweet).toHaveBeenCalledTimes(1);
  });

  it("still publishes the tweet when its content can't be fetched", async () => {
    vi.mocked(addTweetToStorage).mockResolvedValue({
      change: "added",
      metadata: makeMetadata("new"),
    });
    vi.mocked(fetchTweet).mockRejectedValue(new Error("boom"));

    await addTweet("new", "someone");

    expect(publishTweetEvent).toHaveBeenCalledExactlyOnceWith("tweet.added", {
      tweet: {
        id: "new",
        saved: undefined,
        seen: undefined,
        submittedAt: 1000,
        submittedBy: ["someone"],
      },
    });
    expect(removeTweetFromStorage).not.toHaveBeenCalled();
  });

  it("never removes a tweet it just added, even if it is reported gone", async () => {
    vi.mocked(addTweetToStorage).mockResolvedValue({
      change: "added",
      metadata: makeMetadata("gone"),
    });
    vi.mocked(fetchTweet).mockResolvedValue({ tombstone: true });

    await addTweet("gone");

    expect(removeTweetFromStorage).not.toHaveBeenCalled();
    expect(publishTweetEvent).toHaveBeenCalledTimes(1);
  });

  it("publishes an update when a poster is added to an existing tweet", async () => {
    vi.mocked(addTweetToStorage).mockResolvedValue({
      change: "poster-added",
      metadata: makeMetadata("old"),
    });
    vi.mocked(fetchTweet).mockResolvedValue({ data: makeTweet("old") });

    await addTweet("old", "someone");

    expect(publishTweetEvent).toHaveBeenCalledExactlyOnceWith("tweet.updated", {
      tweet: expect.objectContaining({ id: "old" }),
    });
  });

  it("publishes nothing when the add changed nothing", async () => {
    vi.mocked(addTweetToStorage).mockResolvedValue({
      change: "none",
      metadata: makeMetadata("old"),
    });

    await addTweet("old", "someone");

    expect(fetchTweet).not.toHaveBeenCalled();
    expect(publishTweetEvent).not.toHaveBeenCalled();
  });
});
