/**
 * API route for exporting the full tweet collection
 * GET - Download every tweet's stored metadata and content as JSON
 */

import { type NextRequest, NextResponse } from "next/server";
import { requireApiSecret } from "@/lib/api-auth";
import { fetchTweetsForExport, getAllTweetIds } from "@/lib/tweet-service";

/**
 * GET /api/tweets/export
 * Returns the full collection as a downloadable JSON document
 */
export async function GET(request: NextRequest) {
  try {
    const authError = requireApiSecret(request);
    if (authError) {
      return authError;
    }

    const allIds = await getAllTweetIds({ throwOnError: true });

    const tweets = await fetchTweetsForExport(allIds);

    const exportedAt = new Date().toISOString();
    const doc = {
      count: allIds.length,
      exportedAt,
      success: true,
      tweets,
    };

    const yyyymmdd = exportedAt.slice(0, 10).replaceAll("-", "");
    return NextResponse.json(doc, {
      headers: {
        "Content-Disposition": `attachment; filename="tweets-export-${yyyymmdd}.json"`,
      },
    });
  } catch (error) {
    console.error("[API ERROR] Failed to export tweets:", error);
    return NextResponse.json(
      { error: "Internal server error", success: false },
      { status: 500 }
    );
  }
}
