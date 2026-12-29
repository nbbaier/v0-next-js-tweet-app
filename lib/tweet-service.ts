/**
 * Tweet data service
 * Handles fetching and caching logic with clean separation
 */

import type { QuotedTweet, Tweet } from "react-tweet/api";
import { fetchTweet } from "./fxtwitter";
import { getCachedTweets, setCachedTweet } from "./tweet-cache";
import { publishTweetEvent } from "./tweet-realtime";
import {
  addTweetToStorage,
  getSavedTweetIdsFromStorage,
  getTweetIdsFromStorage,
  getTweetMetadataBatch,
  type ReadOptions,
  removeTweetFromStorage,
  type TweetMetadata,
} from "./tweet-storage";

export interface TweetData {
  content?: Tweet; // The actual tweet content from react-tweet
  id: string;
  /**
   * True when the tweet exists but isn't publicly readable (e.g. a protected
   * account), so there is no content to show. Never cached: it is rechecked
   * on each load in case the tweet becomes public.
   */
  restricted?: boolean;
  saved?: boolean; // Whether this tweet is in the saved/pinned list
  seen?: boolean;
  submittedAt?: number; // Unix timestamp (ms) of when the tweet was first added to the feed
  submittedBy: string[]; // Array of poster names
}

function normalizeTweetBase<T extends QuotedTweet | Tweet>(tweet: T): T {
  const entities: Partial<Tweet["entities"]> = tweet.entities ?? {};

  return {
    ...tweet,
    display_text_range: tweet.display_text_range ?? [0, tweet.text.length],
    entities: {
      ...entities,
      hashtags: entities.hashtags ?? [],
      media: entities.media,
      symbols: entities.symbols ?? [],
      urls: entities.urls ?? [],
      user_mentions: entities.user_mentions ?? [],
    },
  };
}

function normalizeTweetContent(tweet: Tweet): Tweet {
  return {
    ...normalizeTweetBase(tweet),
    quoted_tweet: tweet.quoted_tweet
      ? normalizeTweetBase(tweet.quoted_tweet)
      : undefined,
  };
}

/**
 * IDs of every tweet in the collection: the feed (newest first) followed by
 * saved tweets no longer in the feed. If storage is unavailable, failed reads
 * count as empty unless `throwOnError` is set.
 */
export async function getAllTweetIds(options?: ReadOptions): Promise<string[]> {
  const [feedIds, savedIds] = await Promise.all([
    getTweetIdsFromStorage(options),
    getSavedTweetIdsFromStorage(options),
  ]);
  return [...new Set([...feedIds, ...savedIds])];
}

export interface FetchTweetsOptions {
  /**
   * Remove tweets that X reports as deleted or not found from storage, unless
   * they are saved or their metadata (and so their saved status) is missing.
   * Defaults to true; read-only callers (e.g. export) must pass false.
   */
  removeUnavailable?: boolean;
}

interface FetchedContent {
  content?: Tweet;
  restricted?: boolean;
}

async function fetchTweetContent(
  tweetId: string,
  removeUnavailable: boolean
): Promise<FetchedContent> {
  const result = await fetchTweet(tweetId);

  if (result.restricted) {
    return { restricted: true };
  }

  if (result.tombstone || result.notFound) {
    if (!removeUnavailable) {
      return {};
    }
    console.error(
      `[TweetService] Tweet ${tweetId} is unavailable; removing it from storage.`
    );
    await removeTweetFromStorage(tweetId);
    return {};
  }

  return { content: result.data && normalizeTweetContent(result.data) };
}

/**
 * Fetch multiple tweets with caching
 */
export async function fetchTweetsWithCache(
  tweetIds: string[],
  { removeUnavailable = true }: FetchTweetsOptions = {}
): Promise<TweetData[]> {
  // Keep large feed reads in separate Redis pipelines.
  const cachedTweets = await getCachedTweets(tweetIds);
  const metadataBatch = await getTweetMetadataBatch(tweetIds);
  const results = await hydrateTweets(
    tweetIds,
    cachedTweets,
    metadataBatch,
    removeUnavailable
  );
  // Saved tweets stay listed without content so they can still be managed.
  return results.filter(
    (tweet) => tweet.content || tweet.restricted || tweet.saved
  );
}

export async function fetchTweetsForExport(tweetIds: string[]) {
  // Keep every ID, including unavailable tweets, without removing them from storage.
  // A failed Redis read must fail the export rather than leave gaps in it.
  const [cachedTweets, metadataBatch] = await Promise.all([
    getCachedTweets(tweetIds, { throwOnError: true }),
    getTweetMetadataBatch(tweetIds, { throwOnError: true }),
  ]);

  const results = await hydrateTweets(
    tweetIds,
    cachedTweets,
    metadataBatch,
    false
  );
  return tweetIds.map((id, index) => ({
    content: results[index].content ?? null,
    id,
    metadata: metadataBatch[index] ?? null,
  }));
}

async function hydrateTweets(
  tweetIds: string[],
  cachedTweets: (TweetData | null)[],
  metadataBatch: (TweetMetadata | null)[],
  removeUnavailable: boolean
): Promise<TweetData[]> {
  const updates: Promise<void>[] = [];
  const results: TweetData[] = [];
  const contentFetches: Promise<FetchedContent>[] = [];
  const contentFetchIndices: number[] = [];

  // Prepare data and identify missing content
  for (let i = 0; i < tweetIds.length; i += 1) {
    const id = tweetIds[i];
    const cached = cachedTweets[i];
    const metadata = metadataBatch[i];

    if (cached?.content) {
      // Full cache hit (metadata + content)
      const content = normalizeTweetContent(cached.content);
      if (metadata) {
        results.push({
          ...cached,
          content,
          saved: metadata.saved,
          seen: metadata.seen,
          submittedAt: metadata.submittedAt,
          submittedBy: metadata.posters.map((p) => p.name),
        });
      } else {
        results.push({ ...cached, content });
      }
    } else {
      // Missing content or full miss
      // We need to fetch content
      // We'll insert a placeholder and fill it later
      const placeholder: TweetData = {
        content: cached?.content, // Might be undefined
        id,
        saved: metadata?.saved,
        seen: metadata?.seen,
        submittedAt: metadata?.submittedAt,
        submittedBy: metadata?.posters.map((p) => p.name) || [],
      };
      results.push(placeholder);

      // Never remove a tweet that is saved, or that might be
      const canRemove =
        removeUnavailable && metadata !== null && !metadata.saved;

      // Schedule fetch
      contentFetches.push(
        fetchTweetContent(id, canRemove).catch((e): FetchedContent => {
          console.error(`Failed to fetch tweet ${id}`, e);
          return {};
        })
      );
      contentFetchIndices.push(i);
    }
  }

  // Fetch missing content in parallel
  if (contentFetches.length > 0) {
    const fetchedContents = await Promise.all(contentFetches);

    for (let i = 0; i < fetchedContents.length; i += 1) {
      const { content, restricted } = fetchedContents[i];
      const originalIndex = contentFetchIndices[i];
      const tweetData = results[originalIndex];

      if (content) {
        tweetData.content = content;
        // Update cache with new content
        updates.push(setCachedTweet(tweetData.id, tweetData));
      } else if (restricted) {
        tweetData.restricted = true;
      }
    }
  }

  // Wait for any cache updates to complete
  if (updates.length > 0) {
    await Promise.all(updates);
  }

  return results;
}

/**
 * Adds a tweet to the feed (or adds a poster to an existing tweet) and
 * publishes it to connected clients with its content already fetched, so the
 * tweet renders without a page reload. If the content can't be fetched right
 * now, the event is still published without it and the next page load retries.
 */
export async function addTweet(
  tweetId: string,
  submittedBy?: string
): Promise<TweetMetadata> {
  const { change, metadata } = await addTweetToStorage(tweetId, submittedBy);
  if (change === "none") {
    return metadata;
  }

  // Never remove here: a failed lookup must not undo the add that just happened.
  const [fetched] = await fetchTweetsWithCache([tweetId], {
    removeUnavailable: false,
  });
  const tweet: TweetData = fetched ?? {
    id: tweetId,
    saved: metadata.saved,
    seen: metadata.seen,
    submittedAt: metadata.submittedAt,
    submittedBy: metadata.posters.map((p) => p.name),
  };

  await publishTweetEvent(
    change === "added" ? "tweet.added" : "tweet.updated",
    { tweet }
  );
  return metadata;
}
