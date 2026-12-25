"use client";

import { Bookmark, BookmarkCheck, Lock, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useState } from "react";
import { EmbeddedTweet, Tweet } from "react-tweet";
import type { Tweet as TweetType } from "react-tweet/api";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "./ui/button";

export interface TweetWithActionsProps {
  content?: TweetType;
  onDelete?: (tweetId: string) => Promise<void>;
  onToggleSaved?: (
    tweetId: string,
    currentSavedStatus: boolean
  ) => Promise<void>;
  onToggleSeen?: (tweetId: string, currentSeenStatus: boolean) => Promise<void>;
  restricted?: boolean; // The tweet exists but isn't publicly readable (e.g. a protected account)
  saved?: boolean;
  seen?: boolean;
  submittedAt?: number; // Unix timestamp (ms) of when the tweet was first added to the feed
  submittedBy: string[]; // Array of poster names
  tweetId: string;
}

function formatSubmittedAt(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays === 0) {
    return `Today at ${date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
  }
  if (diffDays === 1) {
    return `Yesterday at ${date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
  }
  if (diffDays < 7) {
    return `${diffDays} days ago`;
  }
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function RestrictedTweet({ tweetId }: { tweetId: string }) {
  return (
    <div className="flex w-full max-w-[550px] flex-col gap-3 rounded-xl border border-border bg-muted/40 p-4">
      <div className="flex items-center gap-2 font-medium text-sm">
        <Lock aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
        This post isn't publicly available
      </div>
      <p className="text-muted-foreground text-sm">
        It may be from a protected account. If you follow the author, you can
        still open it on X.
      </p>
      <a
        className="w-fit font-medium text-primary text-sm underline-offset-4 hover:underline"
        href={`https://x.com/i/status/${tweetId}`}
        rel="noopener noreferrer"
        target="_blank"
      >
        View on X
      </a>
    </div>
  );
}

function TweetBody({
  content,
  restricted,
  tweetId,
}: Pick<TweetWithActionsProps, "content" | "restricted" | "tweetId">) {
  if (content) {
    return <EmbeddedTweet tweet={content} />;
  }
  if (restricted) {
    return <RestrictedTweet tweetId={tweetId} />;
  }
  return <Tweet id={tweetId} />;
}

function TweetWithActionsComponent({
  tweetId,
  submittedBy,
  submittedAt,
  seen: initialSeen = false,
  saved: initialSaved = false,
  content,
  restricted,
  onToggleSeen,
  onToggleSaved,
  onDelete,
}: TweetWithActionsProps) {
  const [error, setError] = useState<string | null>(null);
  const [isTogglingSavedStatus, setIsTogglingSavedStatus] = useState(false);
  const [isTogglingSeenStatus, setIsTogglingSeenStatus] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [storedSecret, setStoredSecret] = useState<string>("");
  const isSeen = initialSeen;
  const isSaved = initialSaved;
  const router = useRouter();

  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("tweet_api_secret");
      if (saved) {
        setStoredSecret(saved);
      }
    }
  }, []);

  const handleToggleSaved = useCallback(async () => {
    setIsTogglingSavedStatus(true);
    setError(null);

    try {
      if (onToggleSaved) {
        await onToggleSaved(tweetId, isSaved);
      } else {
        const response = await fetch(`/api/tweets/${tweetId}`, {
          body: JSON.stringify({ saved: !isSaved }),
          headers: {
            "Content-Type": "application/json",
            ...(storedSecret ? { "x-api-secret": storedSecret } : {}),
          },
          method: "PATCH",
        });

        if (!response.ok) {
          const data = await response.json();
          throw new Error(data.error || "Failed to update saved status");
        }

        router.refresh();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update saved status"
      );
    } finally {
      setIsTogglingSavedStatus(false);
    }
  }, [isSaved, onToggleSaved, router, storedSecret, tweetId]);

  const handleToggleSeen = useCallback(async () => {
    setIsTogglingSeenStatus(true);
    setError(null);

    try {
      if (onToggleSeen) {
        // Use the callback for optimistic updates with animation
        await onToggleSeen(tweetId, isSeen);
      } else {
        // Fallback to original behavior
        const response = await fetch(`/api/tweets/${tweetId}`, {
          body: JSON.stringify({ seen: !isSeen }),
          headers: {
            "Content-Type": "application/json",
            ...(storedSecret ? { "x-api-secret": storedSecret } : {}),
          },
          method: "PATCH",
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Failed to update seen status");
        }

        router.refresh();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update seen status"
      );
    } finally {
      setIsTogglingSeenStatus(false);
    }
  }, [isSeen, onToggleSeen, router, storedSecret, tweetId]);

  const handleDelete = useCallback(async () => {
    if (!storedSecret) {
      setError("No API secret found. Please set it in the form above.");
      return;
    }

    setIsDeleting(true);
    setError(null);

    try {
      if (onDelete) {
        // Use the callback for optimistic updates with animation
        await onDelete(tweetId);
        setDialogOpen(false);
        setError(null);
      } else {
        // Fallback to original behavior
        const response = await fetch(`/api/tweets/${tweetId}`, {
          headers: {
            "x-api-secret": storedSecret,
          },
          method: "DELETE",
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Failed to delete tweet");
        }

        setDialogOpen(false);
        setError(null);
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete tweet");
      setIsDeleting(false);
    }
  }, [onDelete, router, storedSecret, tweetId]);

  const handleDialogOpenChange = useCallback((open: boolean) => {
    setDialogOpen(open);
    if (!open) {
      setError(null);
    }
  }, []);

  const handleCancelDelete = useCallback(() => {
    setDialogOpen(false);
    setError(null);
  }, []);

  let seenButtonLabel = isSeen ? "Mark as Unseen" : "Mark as Seen";
  if (isTogglingSeenStatus) {
    seenButtonLabel = "Updating…";
  }

  return (
    <div className="flex w-full flex-col items-center space-y-1">
      {/* Submitter badges */}
      <div className="mb-1 flex w-full max-w-[550px] flex-wrap items-center justify-start gap-2">
        {submittedBy.length > 0 ? (
          submittedBy.map((poster) => (
            <span
              className="rounded-full bg-muted px-2 py-1 text-muted-foreground text-xs"
              key={poster}
            >
              Added by: {poster.charAt(0).toUpperCase() + poster.slice(1)}
            </span>
          ))
        ) : (
          <span className="rounded-full bg-muted px-2 py-1 text-muted-foreground text-xs">
            Added by: Unknown
          </span>
        )}
        {submittedAt ? (
          <span className="text-muted-foreground/70 text-xs">
            {formatSubmittedAt(submittedAt)}
          </span>
        ) : null}
      </div>

      {/* Tweet display with conditional styling for seen tweets */}
      <div
        className={`tweet-container flex w-full justify-center transition-[max-height] duration-300 ${
          isSeen ? "relative max-h-24 overflow-hidden" : ""
        }`}
      >
        <TweetBody
          content={content}
          restricted={restricted}
          tweetId={tweetId}
        />
        {isSeen ? (
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent to-background" />
        ) : null}
      </div>

      {/* Action buttons below the tweet - constrained to tweet width */}
      <div className="flex w-full max-w-[550px] justify-end gap-2">
        <Button
          aria-label={isSaved ? "Unsave tweet" : "Save tweet"}
          disabled={isTogglingSavedStatus}
          onClick={handleToggleSaved}
          size="icon-sm"
          variant="outline"
        >
          {isSaved ? (
            <BookmarkCheck
              aria-hidden="true"
              className="h-4 w-4 text-primary"
            />
          ) : (
            <Bookmark aria-hidden="true" className="h-4 w-4" />
          )}
        </Button>
        {onToggleSeen ? (
          <Button
            disabled={isTogglingSeenStatus}
            onClick={handleToggleSeen}
            size="sm"
            variant="outline"
          >
            {seenButtonLabel}
          </Button>
        ) : null}

        <AlertDialog onOpenChange={handleDialogOpenChange} open={dialogOpen}>
          <AlertDialogTrigger
            render={
              <Button
                aria-label="Delete tweet"
                disabled={isDeleting}
                size="icon-sm"
                variant="outline"
              />
            }
          >
            <Trash2 aria-hidden="true" className="h-4 w-4 text-destructive" />
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete Tweet</AlertDialogTitle>
              <AlertDialogDescription>
                Are you sure you want to delete this tweet? This action cannot
                be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {error ? (
              <output
                aria-live="polite"
                className="block rounded bg-red-50 p-2 text-red-600 text-xs dark:bg-red-900/20"
              >
                {error}
              </output>
            ) : null}
            <AlertDialogFooter>
              <AlertDialogCancel
                disabled={isDeleting}
                onClick={handleCancelDelete}
              >
                Cancel
              </AlertDialogCancel>
              <AlertDialogAction
                aria-label="Delete tweet"
                className="bg-destructive text-white hover:bg-destructive/90"
                disabled={isDeleting}
                onClick={handleDelete}
                type="button"
              >
                {isDeleting ? "Deleting…" : "Delete"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      {/* Error display for seen status toggle */}
      {error && !dialogOpen && (
        <div className="w-full max-w-[550px]">
          <output
            aria-live="polite"
            className="block rounded bg-red-50 p-2 text-red-600 text-xs dark:bg-red-900/20"
          >
            {error}
          </output>
        </div>
      )}
    </div>
  );
}

export function arePropsEqual(
  prevProps: TweetWithActionsProps,
  nextProps: TweetWithActionsProps
) {
  if (prevProps.tweetId !== nextProps.tweetId) {
    return false;
  }
  if (prevProps.seen !== nextProps.seen) {
    return false;
  }
  if (prevProps.saved !== nextProps.saved) {
    return false;
  }
  if (prevProps.submittedAt !== nextProps.submittedAt) {
    return false;
  }
  // Functions are stable if using useCallback properly, but we check them anyway
  if (prevProps.onToggleSeen !== nextProps.onToggleSeen) {
    return false;
  }
  if (prevProps.onToggleSaved !== nextProps.onToggleSaved) {
    return false;
  }
  if (prevProps.onDelete !== nextProps.onDelete) {
    return false;
  }

  if (prevProps.restricted !== nextProps.restricted) {
    return false;
  }

  if (prevProps.content !== nextProps.content) {
    if (!(prevProps.content && nextProps.content)) {
      return false;
    }
    if (prevProps.content.id_str !== nextProps.content.id_str) {
      return false;
    }
  }

  // Deep compare submittedBy array content
  if (prevProps.submittedBy === nextProps.submittedBy) {
    return true;
  }
  if (prevProps.submittedBy.length !== nextProps.submittedBy.length) {
    return false;
  }

  for (let i = 0; i < prevProps.submittedBy.length; i += 1) {
    if (prevProps.submittedBy[i] !== nextProps.submittedBy[i]) {
      return false;
    }
  }

  return true;
}

// Add display name for debugging
TweetWithActionsComponent.displayName = "TweetWithActions";

export const TweetWithActions = memo(TweetWithActionsComponent, arePropsEqual);
