import { enrichTweet, getMediaUrl, getMp4Video } from "react-tweet";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type FxStatus,
  FxTwitterError,
  fetchTweet,
  toReactTweet,
} from "@/lib/fxtwitter";

const TWEET_ID = "1234567890123456789";
const QUOTED_ID = "1234567890123456000";

function makeStatus(overrides: Partial<FxStatus> = {}): FxStatus {
  return {
    author: {
      avatar_url: "https://pbs.twimg.com/profile_images/1/avatar_200x200.jpg",
      id: "42",
      name: "Ada Lovelace",
      screen_name: "ada",
      verification: { type: "individual", verified: true },
    },
    created_at: "Sun Dec 20 21:12:18 +0000 2026",
    created_timestamp: 1_797_801_138,
    id: TWEET_ID,
    lang: "en",
    likes: 12,
    media: null,
    possibly_sensitive: false,
    raw_text: { display_text_range: [0, 11], facets: [], text: "hello world" },
    replies: 3,
    replying_to: null,
    reposts: 4,
    text: "hello world",
    type: "status",
    url: `https://x.com/ada/status/${TWEET_ID}`,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
    status,
  });
}

function stubFetch(response: Response) {
  const mock = vi.fn<typeof fetch>().mockResolvedValue(response);
  vi.stubGlobal("fetch", mock);
  return mock;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("toReactTweet", () => {
  it("maps the core tweet fields", () => {
    const tweet = toReactTweet(makeStatus());

    expect(tweet).toMatchObject({
      __typename: "Tweet",
      conversation_count: 3,
      created_at: "2026-12-20T21:12:18.000Z",
      display_text_range: [0, 11],
      favorite_count: 12,
      id_str: TWEET_ID,
      lang: "en",
      text: "hello world",
    });
    expect(tweet.user).toEqual({
      id_str: "42",
      is_blue_verified: true,
      name: "Ada Lovelace",
      profile_image_shape: "Circle",
      profile_image_url_https:
        "https://pbs.twimg.com/profile_images/1/avatar_200x200.jpg",
      screen_name: "ada",
      verified: false,
      verified_type: undefined,
    });
    expect(tweet.mediaDetails).toBeUndefined();
    expect(tweet.quoted_tweet).toBeUndefined();
  });

  it("maps organization and government verification", () => {
    const org = toReactTweet(
      makeStatus({
        author: {
          screen_name: "acme",
          verification: { type: "organization", verified: true },
        },
      })
    );
    const gov = toReactTweet(
      makeStatus({
        author: {
          screen_name: "gov",
          verification: { type: "government", verified: true },
        },
      })
    );

    expect(org.user.verified_type).toBe("Business");
    expect(org.user.profile_image_shape).toBe("Square");
    expect(gov.user.verified_type).toBe("Government");
  });

  it("converts facets into react-tweet entities", () => {
    const text = "#news hi @grace see https://t.co/abc $TSLA https://t.co/pic";
    const tweet = toReactTweet(
      makeStatus({
        raw_text: {
          display_text_range: [0, 42],
          facets: [
            { indices: [0, 5], original: "news", type: "hashtag" },
            { id: "7", indices: [9, 15], original: "grace", type: "mention" },
            {
              display: "example.com/post",
              indices: [20, 36],
              original: "https://t.co/abc",
              replacement: "https://example.com/post",
              type: "url",
            },
            { indices: [37, 42], original: "TSLA", type: "cashtag" },
            {
              display: "pic.x.com/pic",
              indices: [43, 59],
              original: "https://t.co/pic",
              replacement: `https://x.com/ada/status/${TWEET_ID}/photo/1`,
              type: "media",
            },
            { indices: [6, 8], type: "bold" },
          ],
          text,
        },
        text,
      })
    );

    expect(enrichTweet(tweet).entities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          href: "https://x.com/grace",
          type: "mention",
        }),
        expect.objectContaining({
          href: "https://example.com/post",
          type: "url",
        }),
      ])
    );

    expect(tweet.entities).toEqual({
      hashtags: [{ indices: [0, 5], text: "news" }],
      media: [
        {
          display_url: "pic.x.com/pic",
          expanded_url: `https://x.com/ada/status/${TWEET_ID}/photo/1`,
          indices: [43, 59],
          url: "https://t.co/pic",
        },
      ],
      symbols: [{ indices: [37, 42], text: "TSLA" }],
      urls: [
        {
          display_url: "example.com/post",
          expanded_url: "https://example.com/post",
          indices: [20, 36],
          url: "https://t.co/abc",
        },
      ],
      user_mentions: [
        { id_str: "7", indices: [9, 15], name: "grace", screen_name: "grace" },
      ],
    });
  });

  it("maps photos and videos in their original order", () => {
    const photo = {
      altText: "a cat",
      height: 900,
      type: "photo",
      url: "https://pbs.twimg.com/media/abc.jpg?name=orig",
      width: 960,
    };
    const video = {
      formats: [
        { container: "m3u8", url: "https://video.twimg.com/v/pl.m3u8" },
        {
          bitrate: 256_000,
          codec: "h264",
          container: "mp4",
          url: "https://video.twimg.com/v/low.mp4",
        },
        {
          bitrate: 832_000,
          codec: "hevc",
          container: "mp4",
          url: "https://video.twimg.com/v/hevc.mp4",
        },
      ],
      height: 1080,
      thumbnail_url: "https://pbs.twimg.com/amplify_video_thumb/1/img/t.jpg",
      type: "video",
      url: "https://video.twimg.com/v/high.mp4",
      width: 1920,
    };
    const tweet = toReactTweet(
      makeStatus({
        media: {
          all: [photo, video, { formats: {}, type: "mosaic_photo" }],
          photos: [photo],
          videos: [video],
        },
      })
    );

    const [image, movie] = enrichTweet(tweet).mediaDetails ?? [];
    if (image?.type !== "photo" || movie?.type !== "video") {
      throw new Error("Expected a photo followed by a video");
    }
    expect(getMediaUrl(image, "large")).toBe(
      "https://pbs.twimg.com/media/abc?name=large&format=jpg"
    );
    expect(getMp4Video(movie)?.url).toBe("https://video.twimg.com/v/low.mp4");
    expect(tweet.mediaDetails).toHaveLength(2);
    expect(tweet.mediaDetails?.[0]).toMatchObject({
      ext_alt_text: "a cat",
      media_url_https: "https://pbs.twimg.com/media/abc.jpg?name=orig",
      original_info: { height: 900, width: 960 },
      type: "photo",
    });
    expect(tweet.mediaDetails?.[1]).toMatchObject({
      media_url_https: "https://pbs.twimg.com/amplify_video_thumb/1/img/t.jpg",
      type: "video",
      video_info: {
        aspect_ratio: [1920, 1080],
        variants: [
          {
            content_type: "application/x-mpegURL",
            url: "https://video.twimg.com/v/pl.m3u8",
          },
          {
            bitrate: 256_000,
            content_type: "video/mp4",
            url: "https://video.twimg.com/v/low.mp4",
          },
        ],
      },
    });
  });

  it("always gives a video an mp4 variant and a poster URL", () => {
    const tweet = toReactTweet(
      makeStatus({
        media: {
          all: [
            {
              height: 10,
              type: "gif",
              url: "https://video.twimg.com/tweet_video/a.mp4",
              width: 10,
            },
          ],
        },
      })
    );

    expect(tweet.mediaDetails?.[0]).toMatchObject({
      media_url_https: "https://video.twimg.com/tweet_video/a.mp4",
      type: "animated_gif",
      video_info: {
        variants: [
          {
            content_type: "video/mp4",
            url: "https://video.twimg.com/tweet_video/a.mp4",
          },
        ],
      },
    });
  });

  it("maps a quoted tweet and drops a quoted tombstone", () => {
    const quoted = toReactTweet(
      makeStatus({
        quote: makeStatus({ id: QUOTED_ID, likes: 99, text: "quoted" }),
      })
    );
    const tombstoned = toReactTweet(
      makeStatus({ quote: { reason: "deleted", type: "tombstone" } })
    );

    expect(enrichTweet(quoted).quoted_tweet?.url).toBe(
      `https://x.com/ada/status/${QUOTED_ID}`
    );
    expect(quoted.quoted_tweet).toMatchObject({
      favorite_count: 99,
      id_str: QUOTED_ID,
      reply_count: 3,
      retweet_count: 4,
      self_thread: { id_str: QUOTED_ID },
    });
    expect(tombstoned.quoted_tweet).toBeUndefined();
  });

  it("maps reply context", () => {
    const tweet = toReactTweet(
      makeStatus({ replying_to: { screen_name: "grace", status: QUOTED_ID } })
    );

    expect(tweet.in_reply_to_screen_name).toBe("grace");
    expect(tweet.in_reply_to_status_id_str).toBe(QUOTED_ID);
  });

  it("falls back to the plain text when raw_text is missing", () => {
    const tweet = toReactTweet(makeStatus({ raw_text: null, text: "hi 👋" }));

    expect(tweet.text).toBe("hi 👋");
    expect(tweet.display_text_range).toEqual([0, 4]);
  });
});

describe("fetchTweet", () => {
  it("requests the v2 status endpoint and returns the mapped tweet", async () => {
    const mock = stubFetch(jsonResponse({ code: 200, status: makeStatus() }));

    const result = await fetchTweet(TWEET_ID);

    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock.mock.calls[0][0]).toBe(
      `https://api.fxtwitter.com/2/status/${TWEET_ID}`
    );
    expect(result.data?.id_str).toBe(TWEET_ID);
  });

  it("throws on a bare 404 instead of reporting the tweet as gone", async () => {
    stubFetch(jsonResponse({ code: 404, status: null }, 404));

    await expect(fetchTweet(TWEET_ID)).rejects.toMatchObject({ status: 404 });
  });

  it("reports a deleted tweet as a tombstone", async () => {
    stubFetch(
      jsonResponse(
        { code: 404, status: { reason: "deleted", type: "tombstone" } },
        404
      )
    );

    await expect(fetchTweet(TWEET_ID)).resolves.toEqual({ tombstone: true });
  });

  it("reports a private tweet as restricted", async () => {
    stubFetch(jsonResponse({ code: 401, status: null }, 401));
    await expect(fetchTweet(TWEET_ID)).resolves.toEqual({ restricted: true });

    stubFetch(
      jsonResponse(
        { code: 401, status: { reason: "private", type: "tombstone" } },
        401
      )
    );
    await expect(fetchTweet(TWEET_ID)).resolves.toEqual({ restricted: true });
  });

  it("throws for a tombstone that may be temporary", async () => {
    stubFetch(
      jsonResponse(
        { code: 500, status: { reason: "unavailable", type: "tombstone" } },
        500
      )
    );

    await expect(fetchTweet(TWEET_ID)).rejects.toBeInstanceOf(FxTwitterError);
  });

  it("throws on upstream failures", async () => {
    stubFetch(new Response("bad gateway", { status: 502 }));
    await expect(fetchTweet(TWEET_ID)).rejects.toMatchObject({ status: 502 });
  });

  it("stops sending requests while rate limited, then resumes", async () => {
    // A past clock keeps the back-off from leaking into later tests.
    vi.useFakeTimers({ now: new Date("2020-01-01T00:00:00Z") });
    const limited = stubFetch(
      new Response("slow down", {
        headers: { "retry-after": "30" },
        status: 429,
      })
    );
    await expect(fetchTweet(TWEET_ID)).rejects.toMatchObject({ status: 429 });
    await expect(fetchTweet(TWEET_ID)).rejects.toMatchObject({ status: 429 });
    expect(limited).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(30_001);
    const recovered = stubFetch(
      jsonResponse({ code: 200, status: makeStatus() })
    );
    await expect(fetchTweet(TWEET_ID)).resolves.toHaveProperty("data");
    expect(recovered).toHaveBeenCalledTimes(1);
  });

  it("throws on a 404 that did not come from the API", async () => {
    stubFetch(new Response("not found", { status: 404 }));

    await expect(fetchTweet(TWEET_ID)).rejects.toBeInstanceOf(FxTwitterError);
  });

  it("rejects an invalid tweet id without making a request", async () => {
    const mock = stubFetch(jsonResponse({}));

    await expect(fetchTweet("not-an-id")).rejects.toThrow("Invalid tweet id");
    expect(mock).not.toHaveBeenCalled();
  });

  it("limits concurrent requests", async () => {
    let active = 0;
    let peak = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active -= 1;
        return jsonResponse({ code: 200, status: makeStatus() });
      })
    );

    const results = await Promise.all(
      Array.from({ length: 30 }, () => fetchTweet(TWEET_ID))
    );

    expect(results).toHaveLength(30);
    expect(peak).toBe(8);
  });
});
