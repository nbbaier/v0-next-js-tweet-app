/**
 * API route for individual tweet operations
 * DELETE - Remove a tweet from storage
 */

import { revalidatePath } from "next/cache";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSecret } from "@/lib/api-auth";
import { isValidTweetId } from "@/lib/tweet-parser";
import {
  getTweetMetadata,
  removeTweetFromStorage,
  updateTweetSaved,
  updateTweetSeen,
} from "@/lib/tweet-storage";

const patchBodySchema = z
  .object({
    saved: z.boolean().optional(),
    secret: z.string().optional(),
    seen: z.boolean().optional(),
  })
  .refine((b) => typeof b.seen === "boolean" || typeof b.saved === "boolean", {
    message: "Must provide 'seen' (boolean) or 'saved' (boolean).",
  });

/**
 * DELETE /api/tweets/[id]
 * Removes a tweet from storage
 */
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: tweetId } = await context.params;

    const authError = requireApiSecret(request);
    if (authError) {
      return authError;
    }

    // Validate tweet ID format
    if (!isValidTweetId(tweetId)) {
      return NextResponse.json(
        { error: "Invalid tweet ID format" },
        { status: 400 }
      );
    }

    // Remove from storage
    const removed = await removeTweetFromStorage(tweetId);

    if (!removed) {
      return NextResponse.json({ error: "Tweet not found" }, { status: 404 });
    }

    // Revalidate the home page
    revalidatePath("/");

    return NextResponse.json({
      message: "Tweet removed successfully",
      success: true,
      tweetId,
    });
  } catch (error) {
    console.error("[API ERROR] Failed to delete tweet:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/tweets/[id]
 * Updates tweet metadata (e.g., seen status)
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: tweetId } = await context.params;

    // Parse request body (malformed JSON is treated as no body secret, so
    // auth still runs and fails closed rather than surfacing as a 500)
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      rawBody = undefined;
    }
    const authError = requireApiSecret(request, rawBody);
    if (authError) {
      return authError;
    }

    // Validate tweet ID format
    if (!isValidTweetId(tweetId)) {
      return NextResponse.json(
        { error: "Invalid tweet ID format" },
        { status: 400 }
      );
    }

    // Validate request body shape
    const parseResult = patchBodySchema.safeParse(rawBody);

    if (!parseResult.success) {
      return NextResponse.json(
        {
          error: "Must provide 'seen' (boolean) or 'saved' (boolean).",
        },
        { status: 400 }
      );
    }

    const { seen, saved } = parseResult.data;

    const seenResult =
      seen === undefined ? null : await updateTweetSeen(tweetId, seen);
    const savedResult =
      saved === undefined ? null : await updateTweetSaved(tweetId, saved);
    const written = seenResult ?? savedResult;

    if (!written) {
      return NextResponse.json({ error: "Tweet not found" }, { status: 404 });
    }

    // Combined writes can partially succeed, so reread even if only one returned metadata.
    const updatedMetadata =
      seen !== undefined && saved !== undefined
        ? await getTweetMetadata(tweetId)
        : written;

    // Revalidate the home page
    revalidatePath("/");

    return NextResponse.json({
      metadata: updatedMetadata,
      success: true,
    });
  } catch (error) {
    console.error("[API ERROR] Failed to update tweet:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
