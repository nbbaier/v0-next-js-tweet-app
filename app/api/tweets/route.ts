/**
 * API route for managing tweets
 * POST - Add a new tweet
 * GET - Get all tweets (optional, mainly for testing)
 */

import { revalidatePath } from "next/cache";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireApiSecret } from "@/lib/api-auth";
import { apiError, apiSuccess } from "@/lib/api-response";
import { parseTweetUrl } from "@/lib/tweet-parser";
import { addTweet } from "@/lib/tweet-service";
import { getTweetIdsFromStorage } from "@/lib/tweet-storage";

const postBodySchema = z.object({
  secret: z.string().optional(),
  submittedBy: z.string().trim().max(50).optional(),
  url: z.string().min(1).max(500),
});

/**
 * POST /api/tweets
 * Adds a new tweet to storage and publishes it, with its content, to connected clients
 */
export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json();
    const authError = requireApiSecret(request, rawBody);
    if (authError) {
      return authError;
    }

    const parseResult = postBodySchema.safeParse(rawBody);

    if (!parseResult.success) {
      return apiError("Invalid request body", 400);
    }

    const { url, submittedBy } = parseResult.data;

    // Parse tweet URL
    const parsed = parseTweetUrl(url);
    if (!parsed) {
      return apiError("Invalid tweet URL or ID format", 400);
    }

    // Add to storage (will add new tweet or append poster to existing tweet)
    const metadata = await addTweet(parsed.id, submittedBy);

    // Revalidate the home page to show new tweet
    revalidatePath("/");

    return apiSuccess(
      {
        metadata,
        tweetId: parsed.id,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[API ERROR] Failed to add tweet:", error);
    return apiError("Internal server error", 500);
  }
}

/**
 * GET /api/tweets
 * Returns all tweet IDs (for testing/debugging)
 */
export async function GET(request: NextRequest) {
  try {
    const authError = requireApiSecret(request);
    if (authError) {
      return authError;
    }

    const tweetIds = await getTweetIdsFromStorage();

    return apiSuccess({
      count: tweetIds.length,
      tweetIds,
    });
  } catch (error) {
    console.error("[API ERROR] Failed to get tweets:", error);
    return apiError("Internal server error", 500);
  }
}
