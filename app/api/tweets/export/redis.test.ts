import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { GET } from "./route";

const redis = vi.hoisted(() => ({ mget: vi.fn(), zrange: vi.fn() }));
vi.mock("@/lib/redis", () => ({ redis }));
vi.mock("@/lib/tweet-realtime", () => ({ publishTweetEvent: vi.fn() }));
vi.mock("@/lib/fxtwitter", () => ({
  fetchTweet: async () => ({ notFound: true }),
}));

it("reads each export batch once and keeps missing entries aligned", async () => {
  vi.stubEnv("TWEET_API_SECRET", "secret");
  redis.zrange.mockResolvedValueOnce(["gone"]).mockResolvedValueOnce(["saved"]);
  const metadata = { id: "gone", posters: [], submittedAt: 1 };
  redis.mget.mockImplementation(async (key: string) =>
    key.startsWith("tweet:meta:")
      ? [metadata, null]
      : [null, { content: { text: "saved" }, id: "saved" }]
  );
  const response = await GET(
    new NextRequest("http://localhost/api/tweets/export", {
      headers: { "x-api-secret": "secret" },
    })
  );
  vi.unstubAllEnvs();
  expect((await response.json()).tweets).toMatchObject([
    { content: null, id: "gone", metadata },
    { content: { text: "saved" }, id: "saved", metadata: null },
  ]);
  expect(redis.zrange).toHaveBeenCalledTimes(2);
  expect(redis.mget.mock.calls).toEqual([
    ["tweet:gone", "tweet:saved"],
    ["tweet:meta:gone", "tweet:meta:saved"],
  ]);
});
