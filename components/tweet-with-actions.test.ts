import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("react-tweet", () => ({
  EmbeddedTweet: () => null,
  Tweet: () => null,
}));

import {
  arePropsEqual,
  type TweetWithActionsProps,
} from "./tweet-with-actions";

function makeProps(
  overrides: Partial<TweetWithActionsProps> = {}
): TweetWithActionsProps {
  return {
    saved: false,
    seen: false,
    submittedAt: 1_700_000_000_000,
    submittedBy: ["Alice", "Bob"],
    tweetId: "1234567890",
    ...overrides,
  };
}

describe("TweetWithActions memo comparator (arePropsEqual)", () => {
  it("returns true when submittedBy is a new array with identical contents", () => {
    const prev = makeProps({ submittedBy: ["Alice", "Bob"] });
    const next = makeProps({ submittedBy: ["Alice", "Bob"] });

    expect(prev.submittedBy).not.toBe(next.submittedBy);
    expect(arePropsEqual(prev, next)).toBe(true);
  });

  it("returns false when submittedBy elements or length change", () => {
    const prev = makeProps({ submittedBy: ["Alice"] });

    expect(arePropsEqual(prev, makeProps({ submittedBy: ["Bob"] }))).toBe(
      false
    );
    expect(
      arePropsEqual(prev, makeProps({ submittedBy: ["Alice", "Bob"] }))
    ).toBe(false);
  });

  it("returns false when seen, saved, or restricted flags change", () => {
    const prev = makeProps();

    expect(arePropsEqual(prev, makeProps({ seen: true }))).toBe(false);
    expect(arePropsEqual(prev, makeProps({ saved: true }))).toBe(false);
    expect(arePropsEqual(prev, makeProps({ restricted: true }))).toBe(false);
  });
});
