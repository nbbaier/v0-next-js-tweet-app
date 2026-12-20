/**
 * FxTwitter adapter
 *
 * Fetches tweets from the FxEmbed project's public FxTwitter API
 * (https://docs.fxembed.com) and maps them to the `Tweet` shape react-tweet's
 * `<EmbeddedTweet>` renders, so the rest of the app keeps using react-tweet's
 * types and components.
 */

import type {
  MediaDetails,
  QuotedTweet,
  Tweet,
  TweetBase,
  TweetEntities,
  TweetUser,
} from "react-tweet/api";

const FXTWITTER_API_URL = "https://api.fxtwitter.com/2/status";
const USER_AGENT = "v0-next-js-tweet-app (react-tweet adapter)";
const TWEET_ID_PATTERN = /^\d{1,40}$/;
const DEFAULT_AVATAR_URL =
  "https://abs.twimg.com/sticky/default_profile_images/default_profile_normal.png";

/** FxTwitter allows 1000 requests/minute per IP; keep bursts modest. */
const MAX_CONCURRENT_REQUESTS = 8;
const DEFAULT_RATE_LIMIT_BACKOFF_MS = 60_000;

/** Tombstone reasons that mean the tweet is gone for good, not just hidden from the API. */
const PERMANENT_TOMBSTONE_REASONS = new Set(["deleted", "suspended"]);

type Indices = [number, number];

interface FxFacet {
  display?: string;
  id?: string;
  indices: number[];
  original?: string;
  replacement?: string;
  type: string;
}

interface FxMedia {
  altText?: string;
  formats?: unknown;
  height?: number;
  thumbnail_url?: string | null;
  type: string;
  url?: string;
  width?: number;
}

interface FxVideoFormat {
  bitrate?: number;
  codec?: string;
  container?: string;
  url: string;
}

interface FxUser {
  avatar_url?: string | null;
  id?: string;
  name?: string;
  screen_name?: string;
  verification?: { type?: string | null; verified?: boolean } | null;
}

export interface FxStatus {
  author: FxUser;
  created_at: string;
  created_timestamp?: number;
  id: string;
  is_note_tweet?: boolean;
  lang?: string | null;
  likes?: number;
  media?: { all?: FxMedia[]; photos?: FxMedia[]; videos?: FxMedia[] } | null;
  possibly_sensitive?: boolean;
  quote?: FxStatus | FxTombstone | null;
  raw_text?: {
    display_text_range?: number[];
    facets?: FxFacet[];
    text: string;
  } | null;
  replies?: number;
  replying_to?: { screen_name: string; status: string } | null;
  reposts?: number;
  text: string;
  type: "status";
  url: string;
}

interface FxTombstone {
  reason?: string;
  type: "tombstone";
}

interface FxStatusResponse {
  code?: number;
  message?: string;
  status?: FxStatus | FxTombstone | null;
}

export interface FetchTweetResult {
  data?: Tweet;
  /** Kept for parity with react-tweet's result; this adapter never sets it. */
  notFound?: true;
  /**
   * The tweet exists but isn't publicly readable (HTTP 401, or a "private"
   * tombstone): typically a protected account. It may still be viewable on X
   * by someone who follows the author.
   */
  restricted?: true;
  tombstone?: true;
}

export class FxTwitterError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "FxTwitterError";
    this.status = status;
  }
}

function toIndices(indices: number[]): Indices {
  return [indices[0], indices[1]];
}

function toUser(author: FxUser): TweetUser {
  const type = author.verification?.type;
  let verifiedType: TweetUser["verified_type"];
  if (type === "organization") {
    verifiedType = "Business";
  } else if (type === "government") {
    verifiedType = "Government";
  }

  return {
    id_str: author.id ?? "",
    is_blue_verified: author.verification?.verified ?? false,
    name: author.name ?? author.screen_name ?? "",
    profile_image_shape: type === "organization" ? "Square" : "Circle",
    profile_image_url_https: author.avatar_url ?? DEFAULT_AVATAR_URL,
    screen_name: author.screen_name ?? "",
    verified: false,
    verified_type: verifiedType,
  };
}

function toEntities(facets: FxFacet[]): TweetEntities {
  const entities: TweetEntities = {
    hashtags: [],
    media: [],
    symbols: [],
    urls: [],
    user_mentions: [],
  };

  for (const facet of facets) {
    if (facet.indices.length < 2) {
      continue;
    }
    const indices = toIndices(facet.indices);
    const original = facet.original ?? "";
    const link = {
      display_url: facet.display ?? facet.replacement ?? original,
      expanded_url: facet.replacement ?? original,
      indices,
      url: original,
    };

    switch (facet.type) {
      case "hashtag":
        entities.hashtags.push({ indices, text: original });
        break;
      case "cashtag":
      case "symbol":
        entities.symbols.push({ indices, text: original });
        break;
      case "mention":
        entities.user_mentions.push({
          id_str: facet.id ?? "",
          indices,
          name: original,
          screen_name: original,
        });
        break;
      case "url":
        entities.urls.push(link);
        break;
      case "media":
        entities.media?.push(link);
        break;
      default:
        // Styling facets (bold, italic, ...) have no react-tweet equivalent.
        break;
    }
  }

  if (entities.media?.length === 0) {
    entities.media = undefined;
  }
  return entities;
}

function toVideoVariants(media: FxMedia & { url: string }) {
  const formats = Array.isArray(media.formats)
    ? (media.formats as FxVideoFormat[])
    : [];
  const variants: Extract<
    MediaDetails,
    { type: "video" }
  >["video_info"]["variants"] = [];

  for (const format of formats) {
    if (format.container === "m3u8") {
      variants.push({ content_type: "application/x-mpegURL", url: format.url });
    } else if (
      format.container === "mp4" &&
      (format.codec === undefined || format.codec === "h264")
    ) {
      variants.push({
        bitrate: format.bitrate,
        content_type: "video/mp4",
        url: format.url,
      });
    }
  }

  // react-tweet's player requires at least one mp4 variant.
  if (!variants.some((variant) => variant.content_type === "video/mp4")) {
    variants.push({ content_type: "video/mp4", url: media.url });
  }
  return variants;
}

interface MediaLink {
  display_url: string;
  expanded_url: string;
  indices: Indices;
  url: string;
}

function toMediaDetail(media: FxMedia, link: MediaLink): MediaDetails | null {
  const { url } = media;
  const isPhoto = media.type === "photo";
  const isVideo = media.type === "video" || media.type === "gif";
  if (!(url && (isPhoto || isVideo))) {
    return null;
  }

  const width = media.width ?? 0;
  const height = media.height ?? 0;
  const size = { h: height, resize: "fit", w: width };
  const base = {
    ...link,
    ext_media_availability: { status: "Available" },
    ext_media_color: { palette: [] },
    original_info: { focus_rects: [], height, width },
    sizes: { large: size, medium: size, small: size, thumb: size },
  };

  if (isPhoto) {
    return {
      ...base,
      ext_alt_text: media.altText,
      media_url_https: url,
      type: "photo",
    };
  }
  return {
    ...base,
    media_url_https: media.thumbnail_url ?? url,
    type: media.type === "gif" ? "animated_gif" : "video",
    video_info: {
      aspect_ratio: [width, height],
      variants: toVideoVariants({ ...media, url }),
    },
  };
}

function toMediaDetails(status: FxStatus): MediaDetails[] | undefined {
  const items = status.media?.all ?? [
    ...(status.media?.photos ?? []),
    ...(status.media?.videos ?? []),
  ];
  const mediaFacet = status.raw_text?.facets?.find(
    (facet) => facet.type === "media"
  );
  const link: MediaLink = {
    display_url: mediaFacet?.display ?? status.url,
    expanded_url: mediaFacet?.replacement ?? status.url,
    indices: toIndices(mediaFacet?.indices ?? [0, 0]),
    url: mediaFacet?.original ?? status.url,
  };

  const details = items
    .map((media) => toMediaDetail(media, link))
    .filter((detail) => detail !== null);
  return details.length > 0 ? details : undefined;
}

function toCreatedAt(status: FxStatus): string {
  const date = status.created_timestamp
    ? new Date(status.created_timestamp * 1000)
    : new Date(status.created_at);
  return Number.isNaN(date.getTime()) ? status.created_at : date.toISOString();
}

function toTweetBase(status: FxStatus): TweetBase {
  const text = status.raw_text?.text ?? status.text;
  const range = status.raw_text?.display_text_range;

  return {
    created_at: toCreatedAt(status),
    display_text_range:
      range && range.length >= 2
        ? toIndices(range)
        : [0, Array.from(text).length],
    edit_control: {
      edit_tweet_ids: [status.id],
      editable_until_msecs: "0",
      edits_remaining: "0",
      is_edit_eligible: false,
    },
    entities: toEntities(status.raw_text?.facets ?? []),
    id_str: status.id,
    isEdited: false,
    isStaleEdit: false,
    lang: status.lang ?? "und",
    note_tweet: status.is_note_tweet ? { id: status.id } : undefined,
    text,
    user: toUser(status.author),
  };
}

function toQuotedTweet(status: FxStatus): QuotedTweet {
  return {
    ...toTweetBase(status),
    favorite_count: status.likes ?? 0,
    mediaDetails: toMediaDetails(status),
    reply_count: status.replies ?? 0,
    retweet_count: status.reposts ?? 0,
    self_thread: { id_str: status.id },
  };
}

/** Maps an FxTwitter status to the tweet shape react-tweet renders. */
export function toReactTweet(status: FxStatus): Tweet {
  const quote = status.quote?.type === "status" ? status.quote : undefined;

  return {
    ...toTweetBase(status),
    __typename: "Tweet",
    conversation_count: status.replies ?? 0,
    favorite_count: status.likes ?? 0,
    in_reply_to_screen_name: status.replying_to?.screen_name,
    in_reply_to_status_id_str: status.replying_to?.status,
    mediaDetails: toMediaDetails(status),
    news_action_type: "conversation",
    possibly_sensitive: status.possibly_sensitive,
    quoted_tweet: quote ? toQuotedTweet(quote) : undefined,
  };
}

let activeRequests = 0;
/** After a 429, skip requests until this time instead of piling on. */
let rateLimitedUntil = 0;
const waiting: (() => void)[] = [];

async function withRequestSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeRequests >= MAX_CONCURRENT_REQUESTS) {
    // The finishing request hands its slot over, so the count stays unchanged.
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else {
    activeRequests += 1;
  }

  try {
    return await task();
  } finally {
    const next = waiting.shift();
    if (next) {
      next();
    } else {
      activeRequests -= 1;
    }
  }
}

/**
 * Fetches a tweet from the FxTwitter API. Mirrors the result shape of
 * react-tweet's `fetchTweet`: `data` on success, `tombstone` when FxTwitter
 * explicitly reports the tweet as gone, `restricted` when it isn't publicly
 * readable, and a thrown error for anything else.
 */
export async function fetchTweet(id: string): Promise<FetchTweetResult> {
  const tweetId = String(id);
  if (!TWEET_ID_PATTERN.test(tweetId)) {
    throw new Error(`Invalid tweet id: ${tweetId}`);
  }

  const response = await withRequestSlot(() => {
    if (Date.now() < rateLimitedUntil) {
      throw new FxTwitterError(
        `Skipped tweet ${tweetId}: FxTwitter is rate limiting requests.`,
        429
      );
    }
    return fetch(`${FXTWITTER_API_URL}/${tweetId}`, {
      headers: { "User-Agent": USER_AGENT },
    });
  });
  if (response.status === 429) {
    const retryAfter = Number(response.headers.get("retry-after"));
    rateLimitedUntil =
      Date.now() +
      (retryAfter > 0 ? retryAfter * 1000 : DEFAULT_RATE_LIMIT_BACKOFF_MS);
  }
  const isJson = response.headers
    .get("content-type")
    ?.includes("application/json");
  const body: FxStatusResponse | undefined = isJson
    ? await response.json()
    : undefined;
  const status = body?.status;

  if (status?.type === "tombstone") {
    if (PERMANENT_TOMBSTONE_REASONS.has(status.reason ?? "")) {
      return { tombstone: true };
    }
    if (status.reason === "private") {
      return { restricted: true };
    }
    throw new FxTwitterError(
      `Tweet ${tweetId} is unavailable (${status.reason ?? "unknown reason"}).`,
      response.status
    );
  }

  if (response.status === 401) {
    return { restricted: true };
  }

  // A bare 404 is not trusted as "gone": FxTwitter has returned it for tweets
  // that resolved fine minutes later, and callers delete tweets on `notFound`.
  // It falls through to the error below, so the tweet is kept and retried.
  if (!(response.ok && status?.type === "status")) {
    throw new FxTwitterError(
      body?.message ??
        `Failed to fetch tweet ${tweetId} from FxTwitter with "${response.status}".`,
      response.status
    );
  }

  return { data: toReactTweet(status) };
}
