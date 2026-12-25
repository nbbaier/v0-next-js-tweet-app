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

  // Each useRealtime() call below shares the single SSE connection owned by
  // RealtimeProvider (components/providers.tsx) — they do not open extra
  // connections. Connection status is provider-wide and retries automatically.

  // Tweet added handler
  const { status: statusAdded } = useRealtime<RealtimeEvents, "tweet.added">({
    channels: ["tweets"],
    enabled,
    events: ["tweet.added"],
    onData: (data) => {
      console.log("[Realtime Hook] ✅ Received tweet.added event:", data);
      const { tweet } = data.data;
      setTweets((prev) => {
        if (prev.some((t) => t.id === tweet.id)) {
          // Merge so an event without content never wipes content we have.
          return prev.map((t) => (t.id === tweet.id ? { ...t, ...tweet } : t));
        }
        return [tweet, ...prev];
      });
      console.log("[Realtime] Tweet added:", tweet.id);
    },
  });

  // Tweet removed handler
  useRealtime<RealtimeEvents, "tweet.removed">({
    channels: ["tweets"],
    enabled,
    events: ["tweet.removed"],
    onData: (data) => {
      console.log("[Realtime Hook] ✅ Received tweet.removed event:", data);
      setTweets((prev) => prev.filter((t) => t.id !== data.data.id));
      console.log("[Realtime] Tweet removed:", data.data.id);
    },
  });

  // Tweet updated handler
  useRealtime<RealtimeEvents, "tweet.updated">({
    channels: ["tweets"],
    enabled,
    events: ["tweet.updated"],
    onData: (data) => {
      console.log("[Realtime Hook] ✅ Received tweet.updated event:", data);
      const { tweet } = data.data;
      setTweets((prev) =>
        prev.map((t) => (t.id === tweet.id ? { ...t, ...tweet } : t))
      );
      console.log("[Realtime] Tweet updated:", tweet.id);
    },
  });

  // Tweet saved handler
  useRealtime<RealtimeEvents, "tweet.saved">({
    channels: ["tweets"],
    enabled,
    events: ["tweet.saved"],
    onData: (data) => {
      console.log("[Realtime Hook] Received tweet.saved event:", data);
      setTweets((prev) =>
        prev.map((t) =>
          t.id === data.data.tweetId ? { ...t, saved: data.data.saved } : t
        )
      );
      console.log(
        "[Realtime] Tweet saved status updated:",
        data.data.tweetId,
        data.data.saved
      );
    },
  });

  // Tweet seen handler
  useRealtime<RealtimeEvents, "tweet.seen">({
    channels: ["tweets"],
    enabled,
    events: ["tweet.seen"],
    onData: (data) => {
      console.log("[Realtime Hook] ✅ Received tweet.seen event:", data);
      setTweets((prev) =>
        prev.map((t) =>
          t.id === data.data.tweetId ? { ...t, seen: data.data.seen } : t
        )
      );
      console.log(
        "[Realtime] Tweet seen status updated:",
        data.data.tweetId,
        data.data.seen
      );
    },
  });

  const isConnected = statusAdded === "connected";

  useEffect(() => {
    console.log("[Realtime Hook] Status changed to:", statusAdded);
    if (isConnected) {
      console.log(
        "[Realtime Hook] ✅ Connected! Listening for events on channels: ['tweets']"
      );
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
