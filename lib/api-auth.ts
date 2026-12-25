import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { type ApiErrorResponse, apiError } from "./api-response";

/**
 * Timing-safe string comparison. Hashing first equalizes lengths so
 * timingSafeEqual never throws and length is not observable.
 */
export function secretsMatch(provided: string, expected: string): boolean {
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

function getBodySecret(body: unknown): string | null {
  if (body && typeof body === "object" && "secret" in body) {
    const { secret } = body as { secret?: unknown };
    return typeof secret === "string" ? secret : null;
  }
  return null;
}

/**
 * Validates the request's API secret: the x-api-secret header, falling back
 * to a `secret` field on the parsed request body if one is passed. Fails
 * closed when the env var is missing. Returns null when authorized,
 * otherwise the error response.
 */
export function requireApiSecret(
  request: NextRequest,
  body?: unknown
): NextResponse<ApiErrorResponse> | null {
  const apiSecret = process.env.TWEET_API_SECRET;
  if (!apiSecret) {
    return apiError("API secret not configured on server", 500);
  }
  const provided = request.headers.get("x-api-secret") ?? getBodySecret(body);
  if (!(provided && secretsMatch(provided, apiSecret))) {
    return apiError("Invalid or missing API secret", 401);
  }
  return null;
}
