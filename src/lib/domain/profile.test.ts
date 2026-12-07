import { describe, expect, it } from "vitest";

import { isProfileComplete, MIN_BIO_LENGTH, profileCompleteness } from "./profile";

const complete = {
  name: "Sample Attendee 01",
  jobTitle: "Procurement Lead",
  company: "Sample Retail Corp",
  bio: "Looking for payment and logistics partners.",
  photoPath: "event-1/attendee-1.jpg",
  links: [{ label: "Website", url: "https://example.ph" }],
  tagCounts: { interest: 2, offer: 0, seek: 1 },
};

describe("profileCompleteness", () => {
  it("is 0% for an empty profile and lists everything as missing", () => {
    const result = profileCompleteness({});
    expect(result.percent).toBe(0);
    expect(result.missing).toHaveLength(8);
  });

  it("is 100% when every item is filled", () => {
    const result = profileCompleteness(complete);
    expect(result.percent).toBe(100);
    expect(result.missing).toEqual([]);
    expect(isProfileComplete(complete)).toBe(true);
  });

  it("counts items equally and rounds", () => {
    expect(profileCompleteness({ name: "Sample Attendee 02" }).percent).toBe(13); // 1/8 = 12.5
    expect(profileCompleteness({ name: "A", company: "B", jobTitle: "C" }).percent).toBe(38); // 3/8 = 37.5
    expect(profileCompleteness({ ...complete, photoPath: null }).percent).toBe(88); // 7/8 = 87.5
  });

  it("ignores whitespace-only text and short bios", () => {
    const result = profileCompleteness({ ...complete, name: "   ", bio: "x".repeat(MIN_BIO_LENGTH - 1) });
    expect(result.missing).toEqual(["Name", `Short bio (${MIN_BIO_LENGTH}+ characters)`]);
    expect(isProfileComplete({ ...complete, bio: "  " })).toBe(false);
  });

  it("accepts either an offer or a seek tag for the intents item", () => {
    const offerOnly = profileCompleteness({ ...complete, tagCounts: { interest: 1, offer: 1 } });
    const neither = profileCompleteness({ ...complete, tagCounts: { interest: 1 } });
    expect(offerOnly.items.find((i) => i.key === "intents")?.done).toBe(true);
    expect(neither.items.find((i) => i.key === "intents")?.done).toBe(false);
  });
});
