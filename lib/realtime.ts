import { type InferRealtimeEvents, Realtime } from "@upstash/realtime";
import type { Tweet } from "react-tweet/api";
import { z } from "zod";
import { redis } from "./redis";

const tweetDataSchema = z.object({
  // Trusted as-is: it is produced by our own server, not by clients.
  content: z.custom<Tweet>().optional(),
  id: z.string(),
  restricted: z.boolean().optional(),
  saved: z.boolean().optional(),
  seen: z.boolean().optional(),
  submittedAt: z.number().optional(),
  submittedBy: z.array(z.string()),
});

const schema = {
  tweet: {
    added: z.object({
      tweet: tweetDataSchema,
    }),
    removed: z.object({
      id: z.string(),
    }),
    saved: z.object({
      saved: z.boolean(),
      tweetId: z.string(),
    }),
    seen: z.object({
      seen: z.boolean(),
      tweetId: z.string(),
    }),
    updated: z.object({
      tweet: tweetDataSchema,
    }),
  },
};

export const realtime = new Realtime({
  maxDurationSecs: 300,
  redis,
  schema,
});

export type RealtimeEvents = InferRealtimeEvents<typeof realtime>;
