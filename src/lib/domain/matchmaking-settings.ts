/**
 * Organizer controls for matchmaking (NET-04-5). Pure functions and zod schemas, no I/O.
 *
 * Weights: an organizer sets a whole number from 0 to 5 for each factor (shared interests, an offer
 * that meets a seek, a group pair that is meant to meet). One step is worth POINTS_PER_WEIGHT points,
 * so the defaults 2 / 4 / 1 are exactly the 10 / 20 / 5 points of NET-04-1 and an event that never
 * touches the settings ranks people the way it always did. A weight of 0 switches that factor off.
 * Stored in networking.matchmaking_settings (no row = defaults).
 */
import { z } from "zod";

import { DEFAULT_MATCH_WEIGHTS, type MatchWeights } from "@/lib/domain/matching";

export const WEIGHT_MIN = 0;
export const WEIGHT_MAX = 5;
/** Points one weight step adds to the score. */
export const POINTS_PER_WEIGHT = 5;

/** The three factors an organizer can weigh, as they are stored (0-5). */
export type OrganizerWeights = {
  sharedInterest: number;
  offerMeetsSeek: number;
  groupPair: number;
};

export const DEFAULT_ORGANIZER_WEIGHTS: Readonly<OrganizerWeights> = Object.freeze({
  sharedInterest: DEFAULT_MATCH_WEIGHTS.sharedInterest / POINTS_PER_WEIGHT,
  offerMeetsSeek: DEFAULT_MATCH_WEIGHTS.offerMeetsSeek / POINTS_PER_WEIGHT,
  groupPair: DEFAULT_MATCH_WEIGHTS.groupPair / POINTS_PER_WEIGHT,
});

/** What each factor means, in the words the settings page shows. */
export const WEIGHT_FIELDS = [
  {
    key: "sharedInterest",
    label: "Shared interests",
    help: "Points for each interest two people both picked.",
  },
  {
    key: "offerMeetsSeek",
    label: "Offer meets seek",
    help: "Points each time one person offers what the other looks for (counted in both directions).",
  },
  {
    key: "groupPair",
    label: "Group pair",
    help: "Bonus when the event's group rules say the two groups are meant to meet. Only used when something else matched.",
  },
] as const satisfies readonly { key: keyof OrganizerWeights; label: string; help: string }[];

const WEIGHT_MESSAGE = "Enter a whole number from 0 to 5.";

/**
 * A number, or text that is a plain whole number. z.coerce would turn null, "" and [] into 0 (a weight
 * that is silently switched off), so only a real number or non-empty numeric text goes through.
 */
const weight = z.preprocess(
  (value) => (typeof value === "string" && /^\s*\d+\s*$/.test(value) ? Number(value) : value),
  z
    .number({ error: WEIGHT_MESSAGE })
    .int({ error: WEIGHT_MESSAGE })
    .min(WEIGHT_MIN, { error: WEIGHT_MESSAGE })
    .max(WEIGHT_MAX, { error: WEIGHT_MESSAGE }),
);

/** Input of the save-weights server action. Validated on the server before any write. */
export const matchmakingWeightsInput = z.object({
  eventId: z.uuid(),
  sharedInterest: weight,
  offerMeetsSeek: weight,
  groupPair: weight,
});

export type MatchmakingWeightsInput = z.infer<typeof matchmakingWeightsInput>;

/** Input of the pin server action: recommend `attendeeId` to everyone in `groupId`. */
export const pinInput = z.object({
  eventId: z.uuid(),
  attendeeId: z.uuid(),
  groupId: z.uuid(),
});

export type PinInput = z.infer<typeof pinInput>;

/** Input of the unpin server action. */
export const unpinInput = z.object({ eventId: z.uuid(), pinId: z.uuid() });

/** Input of the preview page: the attendee whose recommendations to show. */
export const previewInput = z.object({ eventId: z.uuid(), attendeeId: z.uuid() });

/** One row of networking.matchmaking_settings, or null when the event has none. */
export type WeightsRow = {
  weight_shared_interest: number;
  weight_offer_meets_seek: number;
  weight_group_pair: number;
} | null;

function clampWeight(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= WEIGHT_MIN && value <= WEIGHT_MAX ? value : fallback;
}

/** Stored row (or none) to organizer weights. A missing or damaged value falls back to its default. */
export function readWeights(row: WeightsRow | undefined): OrganizerWeights {
  if (!row) return { ...DEFAULT_ORGANIZER_WEIGHTS };
  return {
    sharedInterest: clampWeight(row.weight_shared_interest, DEFAULT_ORGANIZER_WEIGHTS.sharedInterest),
    offerMeetsSeek: clampWeight(row.weight_offer_meets_seek, DEFAULT_ORGANIZER_WEIGHTS.offerMeetsSeek),
    groupPair: clampWeight(row.weight_group_pair, DEFAULT_ORGANIZER_WEIGHTS.groupPair),
  };
}

/** Organizer weights (0-5) to the points scoreMatch() adds. */
export function weightsToPoints(weights: OrganizerWeights): MatchWeights {
  return {
    sharedInterest: weights.sharedInterest * POINTS_PER_WEIGHT,
    offerMeetsSeek: weights.offerMeetsSeek * POINTS_PER_WEIGHT,
    groupPair: weights.groupPair * POINTS_PER_WEIGHT,
  };
}

/** True when every weight is the default (the page then says "default"). */
export function isDefaultWeights(weights: OrganizerWeights): boolean {
  return (
    weights.sharedInterest === DEFAULT_ORGANIZER_WEIGHTS.sharedInterest &&
    weights.offerMeetsSeek === DEFAULT_ORGANIZER_WEIGHTS.offerMeetsSeek &&
    weights.groupPair === DEFAULT_ORGANIZER_WEIGHTS.groupPair
  );
}
