/**
 * Tweet caching service - Upstash KV implementation
 */

import { redis } from "./redis";
import type { TweetData } from "./tweet-service";
import type { ReadOptions } from "./tweet-storage";

const CACHE_KEY_PREFIX = "tweet:";

export async function getCachedTweets(
  tweetIds: string[],
  { throwOnError = false }: ReadOptions = {}
): Promise<(TweetData | null)[]> {
  if (tweetIds.length === 0) {
    return [];
  }

  try {
    const keys = tweetIds.map((id) => `${CACHE_KEY_PREFIX}${id}`);
    const cached = await redis.mget<TweetData[]>(...keys);

    // Log hit/miss stats? Maybe too noisy for bulk.
    return cached;
  } catch (error) {
    console.error("[Cache ERROR] Failed to mget tweets:", error);
    if (throwOnError) {
      throw error;
    }
    return new Array(tweetIds.length).fill(null);
  }
}

/**
 * Caches a tweet's content with no expiry: content is fetched once and kept
 * until the tweet is removed (see `deleteCachedTweet`).
 */
export async function setCachedTweet(
  tweetId: string,
  data: TweetData
): Promise<void> {
  try {
    await redis.set(`${CACHE_KEY_PREFIX}${tweetId}`, data);
    // console.log(`[Cache SET] Tweet ${tweetId}`);
  } catch (error) {
    console.error(`[Cache ERROR] Failed to set tweet ${tweetId}:`, error);
  }
}

/**
 * Deletes a tweet's cached content. Errors propagate so a removal that leaves
 * an orphaned cache entry is reported rather than silently ignored.
 */
export async function deleteCachedTweet(tweetId: string): Promise<void> {
  await redis.del(`${CACHE_KEY_PREFIX}${tweetId}`);
}
