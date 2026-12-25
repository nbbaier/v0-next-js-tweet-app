import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { requireApiSecret } from "./api-auth";
import { apiError, apiSuccess } from "./api-response";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("api-response helpers", () => {
  it("wraps success payloads with success: true", async () => {
    const response = apiSuccess(
      { count: 2, tweetIds: ["1", "2"] },
      { status: 201 }
    );

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({
      count: 2,
      success: true,
      tweetIds: ["1", "2"],
    });
  });

  it("wraps error payloads with success: false and status code", async () => {
    const response = apiError("Tweet not found", 404);

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Tweet not found",
      success: false,
    });
  });

  it("returns { success: false, error } from requireApiSecret on auth failure", async () => {
    vi.stubEnv("TWEET_API_SECRET", "expected-secret");
    const request = new NextRequest("http://localhost/api/tweets");

    const response = requireApiSecret(request);
    expect(response).not.toBeNull();
    expect(response?.status).toBe(401);
    await expect(response?.json()).resolves.toEqual({
      error: "Invalid or missing API secret",
      success: false,
    });
  });

  it("returns 500 with { success: false, error } when secret env is unset", async () => {
    vi.stubEnv("TWEET_API_SECRET", "");
    const request = new NextRequest("http://localhost/api/tweets");

    const response = requireApiSecret(request);
    expect(response?.status).toBe(500);
    await expect(response?.json()).resolves.toEqual({
      error: "API secret not configured on server",
      success: false,
    });
  });
});
