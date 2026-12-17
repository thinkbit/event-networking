// NET-04-5: weights (0 to 5), their translation into points, and the organizer inputs.
import { describe, expect, it } from "vitest";

import { DEFAULT_MATCH_WEIGHTS } from "./matching";
import {
  DEFAULT_ORGANIZER_WEIGHTS,
  POINTS_PER_WEIGHT,
  WEIGHT_FIELDS,
  isDefaultWeights,
  matchmakingWeightsInput,
  pinInput,
  previewInput,
  readWeights,
  unpinInput,
  weightsToPoints,
} from "./matchmaking-settings";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const PERSON = "c0000000-0000-4000-8000-000000000010";
const GROUP = "f0000000-0000-4000-8000-000000000001";

describe("default weights", () => {
  it("are 2, 4 and 1, which are exactly the points of NET-04-1 (so an untouched event ranks as before)", () => {
    expect(DEFAULT_ORGANIZER_WEIGHTS).toEqual({ sharedInterest: 2, offerMeetsSeek: 4, groupPair: 1 });
    expect(weightsToPoints(DEFAULT_ORGANIZER_WEIGHTS)).toEqual(DEFAULT_MATCH_WEIGHTS);
  });

  it("are whole numbers inside 0 to 5", () => {
    for (const value of Object.values(DEFAULT_ORGANIZER_WEIGHTS)) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(5);
    }
  });

  it("have a label and a help text for each factor, in the order shown on the page", () => {
    expect(WEIGHT_FIELDS.map((f) => f.key)).toEqual(["sharedInterest", "offerMeetsSeek", "groupPair"]);
    for (const field of WEIGHT_FIELDS) {
      expect(field.label.length).toBeGreaterThan(0);
      expect(field.help.length).toBeGreaterThan(10);
    }
  });
});

describe("weightsToPoints", () => {
  it("multiplies each weight by the points of one step", () => {
    expect(weightsToPoints({ sharedInterest: 5, offerMeetsSeek: 1, groupPair: 3 })).toEqual({
      sharedInterest: 5 * POINTS_PER_WEIGHT,
      offerMeetsSeek: 1 * POINTS_PER_WEIGHT,
      groupPair: 3 * POINTS_PER_WEIGHT,
    });
  });

  it("turns a weight of 0 into 0 points (the factor is off)", () => {
    expect(weightsToPoints({ sharedInterest: 0, offerMeetsSeek: 0, groupPair: 0 })).toEqual({ sharedInterest: 0, offerMeetsSeek: 0, groupPair: 0 });
  });
});

describe("readWeights", () => {
  it("uses the defaults when the event has no settings row", () => {
    expect(readWeights(null)).toEqual(DEFAULT_ORGANIZER_WEIGHTS);
    expect(readWeights(undefined)).toEqual(DEFAULT_ORGANIZER_WEIGHTS);
  });

  it("reads a stored row", () => {
    expect(readWeights({ weight_shared_interest: 5, weight_offer_meets_seek: 0, weight_group_pair: 3 })).toEqual({
      sharedInterest: 5,
      offerMeetsSeek: 0,
      groupPair: 3,
    });
  });

  it("falls back to the default of any value that is not a whole number from 0 to 5 (a damaged row never breaks the page)", () => {
    const row = { weight_shared_interest: 9, weight_offer_meets_seek: -1, weight_group_pair: 1.5 };
    expect(readWeights(row)).toEqual(DEFAULT_ORGANIZER_WEIGHTS);
    expect(readWeights({ weight_shared_interest: Number.NaN, weight_offer_meets_seek: "4" as never, weight_group_pair: null as never })).toEqual(
      DEFAULT_ORGANIZER_WEIGHTS,
    );
  });

  it("says whether the weights are the defaults", () => {
    expect(isDefaultWeights(DEFAULT_ORGANIZER_WEIGHTS)).toBe(true);
    expect(isDefaultWeights({ ...DEFAULT_ORGANIZER_WEIGHTS, groupPair: 0 })).toBe(false);
  });
});

describe("matchmakingWeightsInput", () => {
  const ok = { eventId: EVENT, sharedInterest: 0, offerMeetsSeek: 3, groupPair: 5 };

  it("accepts whole numbers from 0 to 5, including the edges", () => {
    expect(matchmakingWeightsInput.safeParse(ok).success).toBe(true);
    expect(matchmakingWeightsInput.safeParse({ ...ok, sharedInterest: 5, groupPair: 0 }).success).toBe(true);
  });

  it("accepts numbers sent as text (a form field)", () => {
    const parsed = matchmakingWeightsInput.safeParse({ ...ok, offerMeetsSeek: "4" });
    expect(parsed.success && parsed.data.offerMeetsSeek).toBe(4);
  });

  it.each([
    ["above 5", { sharedInterest: 6 }],
    ["below 0", { offerMeetsSeek: -1 }],
    ["a fraction", { groupPair: 2.5 }],
    ["not a number", { sharedInterest: "lots" }],
    ["empty text", { sharedInterest: "" }],
    ["infinity", { groupPair: Number.POSITIVE_INFINITY }],
    ["NaN", { groupPair: Number.NaN }],
    ["null", { sharedInterest: null }],
  ])("rejects a weight that is %s", (_label, patch) => {
    expect(matchmakingWeightsInput.safeParse({ ...ok, ...patch }).success).toBe(false);
  });

  it("rejects a missing weight and a bad event id", () => {
    expect(matchmakingWeightsInput.safeParse({ eventId: EVENT, sharedInterest: 1, offerMeetsSeek: 1 }).success).toBe(false);
    expect(matchmakingWeightsInput.safeParse({ ...ok, eventId: "nope" }).success).toBe(false);
  });

  it("explains a bad weight in plain words", () => {
    const parsed = matchmakingWeightsInput.safeParse({ ...ok, sharedInterest: 7 });
    expect(parsed.success ? "" : parsed.error.issues[0].message).toBe("Enter a whole number from 0 to 5.");
  });
});

describe("pin, unpin and preview inputs", () => {
  it("need uuids", () => {
    expect(pinInput.safeParse({ eventId: EVENT, attendeeId: PERSON, groupId: GROUP }).success).toBe(true);
    expect(pinInput.safeParse({ eventId: EVENT, attendeeId: "x", groupId: GROUP }).success).toBe(false);
    expect(pinInput.safeParse({ eventId: EVENT, attendeeId: PERSON }).success).toBe(false);
    expect(unpinInput.safeParse({ eventId: EVENT, pinId: GROUP }).success).toBe(true);
    expect(unpinInput.safeParse({ eventId: EVENT, pinId: "../etc" }).success).toBe(false);
    expect(previewInput.safeParse({ eventId: EVENT, attendeeId: PERSON }).success).toBe(true);
    expect(previewInput.safeParse({ eventId: EVENT, attendeeId: "" }).success).toBe(false);
  });
});
