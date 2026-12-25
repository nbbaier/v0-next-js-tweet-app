/**
 * React hook for real-time tweet updates via Upstash Realtime
 */

"use client";

import { useRealtime } from "@upstash/realtime/client";
import { useEffect, useState } from "react";
import type { RealtimeEvents } from "@/lib/realtime";
import type { TweetData } from "@/lib/tweet-service";

interface UseRealtimeTweetsOptions {
  enabled?: boolean;
  onConnected?: () => void;
  onDisconnected?: () => void;
  onError?: (error: Error) => void;
}

export function useRealtimeTweets(
  initialTweets: TweetData[],
  options: UseRealtimeTweetsOptions = {}
) {
  const { enabled = true, onError, onConnected, onDisconnected } = options;
  const [tweets, setTweets] = useState<TweetData[]>(initialTweets);

  // Tweet added handler
  const { status: statusAdded } = useRealtime<RealtimeEvents, "tweet.added">({
    channels: ["tweets"],
    enabled,
    events: ["tweet.added"],
    onData: (data) => {
      const { tweet } = data.data;
      setTweets((prev) => {
        if (prev.some((t) => t.id === tweet.id)) {
          // Merge so an event without content never wipes content we have.
          return prev.map((t) => (t.id === tweet.id ? { ...t, ...tweet } : t));
        }
        return [tweet, ...prev];
      });
    },
  });

  // Tweet removed handler
  useRealtime<RealtimeEvents, "tweet.removed">({
    channels: ["tweets"],
    enabled,
    events: ["tweet.removed"],
    onData: (data) => {
      setTweets((prev) => prev.filter((t) => t.id !== data.data.id));
    },
  });

  // Tweet updated handler
  useRealtime<RealtimeEvents, "tweet.updated">({
    channels: ["tweets"],
    enabled,
    events: ["tweet.updated"],
    onData: (data) => {
      const { tweet } = data.data;
      setTweets((prev) =>
        prev.map((t) => (t.id === tweet.id ? { ...t, ...tweet } : t))
      );
    },
  });

  // Tweet saved handler
  useRealtime<RealtimeEvents, "tweet.saved">({
    channels: ["tweets"],
    enabled,
    events: ["tweet.saved"],
    onData: (data) => {
      setTweets((prev) =>
        prev.map((t) =>
          t.id === data.data.tweetId ? { ...t, saved: data.data.saved } : t
        )
      );
    },
  });

  // Tweet seen handler
  useRealtime<RealtimeEvents, "tweet.seen">({
    channels: ["tweets"],
    enabled,
    events: ["tweet.seen"],
    onData: (data) => {
      setTweets((prev) =>
        prev.map((t) =>
          t.id === data.data.tweetId ? { ...t, seen: data.data.seen } : t
        )
      );
    },
  });

  const isConnected = statusAdded === "connected";

  useEffect(() => {
    if (isConnected) {
      onConnected?.();
    } else if (statusAdded === "disconnected") {
      onDisconnected?.();
    } else if (statusAdded === "error") {
      onError?.(new Error("Realtime connection error"));
    }
  }, [statusAdded, isConnected, onConnected, onDisconnected, onError]);

  useEffect(() => {
    setTweets(initialTweets);
  }, [initialTweets]);

  return {
    isConnected,
    setTweets,
    tweets,
  };
}
