import { describe, expect, it } from "vitest";

import {
  PHOTO_MAX_BYTES,
  PROFILE_LIMITS,
  buildPhotoPath,
  charLength,
  checkPhoto,
  checkPhotoSelection,
  formatFileSize,
  isOwnPhotoPath,
  isSafeLinkUrl,
  joinCodeSchema,
  normalizeLinkUrl,
  parseProfileInput,
  readStoredLinks,
  sniffImageType,
} from "./profile-input";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
const GIF = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0]);

const valid = {
  name: "Sample Attendee 01",
  jobTitle: "Procurement Lead",
  company: "Sample Retail Corp",
  bio: "Looking for payment and logistics partners.",
  linkLabels: ["Website"],
  linkUrls: ["https://example.ph"],
};

describe("parseProfileInput", () => {
  it("accepts a full profile and trims values", () => {
    const result = parseProfileInput({ ...valid, name: "  Sample Attendee 01  ", company: " Sample Retail Corp " });
    expect(result).toEqual({
      ok: true,
      data: {
        name: "Sample Attendee 01",
        jobTitle: "Procurement Lead",
        company: "Sample Retail Corp",
        bio: "Looking for payment and logistics partners.",
        links: [{ label: "Website", url: "https://example.ph" }],
      },
    });
  });

  it("requires a display name", () => {
    for (const name of ["", "   ", null, undefined]) {
      const result = parseProfileInput({ ...valid, name });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors.name).toBe("Display name is required.");
    }
  });

  it("stores empty optional fields as null", () => {
    const result = parseProfileInput({ name: "Sample Attendee 02", jobTitle: " ", company: "", bio: "\n " });
    expect(result).toEqual({
      ok: true,
      data: { name: "Sample Attendee 02", jobTitle: null, company: null, bio: null, links: [] },
    });
  });

  it("limits the bio to 500 characters", () => {
    expect(parseProfileInput({ ...valid, bio: "x".repeat(PROFILE_LIMITS.bio) }).ok).toBe(true);
    const result = parseProfileInput({ ...valid, bio: "x".repeat(PROFILE_LIMITS.bio + 1) });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.bio).toBe("Short bio must be at most 500 characters.");
  });

  it("counts a CRLF line break from the browser as one character", () => {
    const bio = `${"x".repeat(249)}\r\n${"y".repeat(250)}`; // 500 characters once normalized
    const result = parseProfileInput({ ...valid, bio });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.bio).toBe(`${"x".repeat(249)}\n${"y".repeat(250)}`);
  });

  it("counts emoji as one character, like the database", () => {
    expect(charLength("👍")).toBe(1);
    expect(parseProfileInput({ ...valid, bio: "👍".repeat(PROFILE_LIMITS.bio) }).ok).toBe(true);
  });

  it("limits name, job title and company", () => {
    for (const field of ["name", "jobTitle", "company"] as const) {
      const result = parseProfileInput({ ...valid, [field]: "a".repeat(PROFILE_LIMITS[field] + 1) });
      expect(result.ok, field).toBe(false);
      if (!result.ok) expect(result.errors[field], field).toMatch(/at most 100 characters/);
    }
  });

  it("rejects line breaks and control characters in single-line fields", () => {
    expect(parseProfileInput({ ...valid, company: "Sample\nCorp" }).ok).toBe(false);
    expect(parseProfileInput({ ...valid, jobTitle: "Lead\u0000" }).ok).toBe(false);
    expect(parseProfileInput({ ...valid, bio: "Line one\nLine two" }).ok).toBe(true);
  });

  it("ignores empty link rows and fills a missing label from the host", () => {
    const result = parseProfileInput({
      ...valid,
      linkLabels: ["", "Portfolio", ""],
      linkUrls: ["www.example.ph/me", "https://example.com/work", ""],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.links).toEqual([
        { label: "example.ph", url: "https://www.example.ph/me" },
        { label: "Portfolio", url: "https://example.com/work" },
      ]);
    }
  });

  it("rejects an invalid link and a label without a URL", () => {
    const bad = parseProfileInput({ ...valid, linkLabels: ["Me"], linkUrls: ["javascript:alert(1)"] });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.links).toMatch(/not a valid web address/);
    expect(parseProfileInput({ ...valid, linkLabels: ["Only label"], linkUrls: [""] }).ok).toBe(false);
  });

  it("limits the number of links and the label length", () => {
    const eleven = Array.from({ length: 11 }, (_, i) => `https://example.ph/${i}`);
    const tooMany = parseProfileInput({ ...valid, linkLabels: eleven.map(() => "L"), linkUrls: eleven });
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.errors.links).toBe("Add at most 10 links.");
    const ten = parseProfileInput({ ...valid, linkLabels: eleven.slice(1).map(() => "L"), linkUrls: eleven.slice(1) });
    expect(ten.ok).toBe(true);
    const longLabel = parseProfileInput({ ...valid, linkLabels: ["x".repeat(41)], linkUrls: ["https://example.ph"] });
    expect(longLabel.ok).toBe(false);
  });
});

describe("normalizeLinkUrl", () => {
  it("accepts http(s) and adds https:// when the scheme is missing", () => {
    expect(normalizeLinkUrl("https://example.ph/me")).toBe("https://example.ph/me");
    expect(normalizeLinkUrl("http://example.ph")).toBe("http://example.ph");
    expect(normalizeLinkUrl("example.ph/me")).toBe("https://example.ph/me");
    expect(normalizeLinkUrl("  linkedin.com/in/sample-attendee ")).toBe("https://linkedin.com/in/sample-attendee");
    expect(normalizeLinkUrl("example.ph:8080/path")).toBe("https://example.ph:8080/path");
  });

  it("rejects other schemes, credentials, spaces, bare hosts and empty input", () => {
    for (const bad of [
      "javascript:alert(1)",
      "data:text/html,<b>x</b>",
      "mailto:someone@example.ph",
      "ftp://example.ph/file",
      "https://user:pass@example.ph",
      "https://exa mple.ph",
      "localhost",
      "https://example.",
      "",
      "   ",
      `https://example.ph/${"a".repeat(PROFILE_LIMITS.linkUrl)}`,
    ]) {
      expect(normalizeLinkUrl(bad), bad).toBeNull();
    }
  });
});

describe("stored links", () => {
  it("isSafeLinkUrl allows only http and https", () => {
    expect(isSafeLinkUrl("https://example.ph")).toBe(true);
    expect(isSafeLinkUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeLinkUrl("not a url")).toBe(false);
    expect(isSafeLinkUrl(42)).toBe(false);
  });

  it("readStoredLinks drops anything unsafe or malformed", () => {
    expect(
      readStoredLinks([
        { label: "Website", url: "https://example.ph" },
        { label: "Bad", url: "javascript:alert(1)" },
        { url: "https://example.com" },
        "text",
        null,
      ]),
    ).toEqual([
      { label: "Website", url: "https://example.ph" },
      { label: "https://example.com", url: "https://example.com" },
    ]);
    expect(readStoredLinks(null)).toEqual([]);
    expect(readStoredLinks({})).toEqual([]);
  });
});

describe("joinCodeSchema", () => {
  it("uppercases and strips spaces and dashes", () => {
    expect(joinCodeSchema.parse(" expo2026 ")).toBe("EXPO2026");
    expect(joinCodeSchema.parse("expo-2026")).toBe("EXPO2026");
    expect(joinCodeSchema.parse("EXPO 2026")).toBe("EXPO2026");
  });

  it("rejects codes of the wrong shape", () => {
    for (const bad of ["", "ABC", "ABCDEFGHIJKLM", "EXPO_2026", "EXPO#2026"]) {
      expect(joinCodeSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
});

describe("photo validation", () => {
  it("detects the real type from the first bytes", () => {
    expect(sniffImageType(PNG)).toBe("image/png");
    expect(sniffImageType(JPG)).toBe("image/jpeg");
    expect(sniffImageType(WEBP)).toBe("image/webp");
    expect(sniffImageType(GIF)).toBeNull();
    expect(sniffImageType(new Uint8Array())).toBeNull();
  });

  it("accepts PNG, JPG and WebP up to 2 MB", () => {
    expect(checkPhoto({ type: "image/png", size: 1000 }, PNG)).toEqual({ ok: true, contentType: "image/png", extension: "png" });
    expect(checkPhoto({ type: "image/jpeg", size: 1000 }, JPG)).toEqual({ ok: true, contentType: "image/jpeg", extension: "jpg" });
    expect(checkPhoto({ type: "image/webp", size: PHOTO_MAX_BYTES }, WEBP)).toEqual({
      ok: true,
      contentType: "image/webp",
      extension: "webp",
    });
  });

  it("rejects a file over 2 MB and an empty file", () => {
    const big = checkPhoto({ type: "image/png", size: PHOTO_MAX_BYTES + 1 }, PNG);
    expect(big).toEqual({ ok: false, error: "The photo is larger than 2 MB. Choose a smaller one." });
    expect(checkPhoto({ type: "image/png", size: 0 }, new Uint8Array()).ok).toBe(false);
  });

  it("rejects other formats and files whose content does not match the declared type", () => {
    expect(checkPhoto({ type: "image/gif", size: 1000 }, GIF).ok).toBe(false);
    expect(checkPhoto({ type: "image/png", size: 1000 }, GIF).ok).toBe(false);
    expect(checkPhoto({ type: "image/png", size: 1000 }, JPG).ok).toBe(false); // a JPEG renamed to .png
    expect(checkPhoto({ type: "", size: 1000 }, PNG).ok).toBe(false);
    expect(checkPhoto({ type: "text/html", size: 1000 }, Uint8Array.from([0x3c, 0x68, 0x74, 0x6d, 0x6c])).ok).toBe(false);
  });
});

describe("photo paths", () => {
  const event = "e0000000-0000-4000-8000-000000000001";
  const attendee = "c0000000-0000-4000-8000-000000000001";

  it("builds <event>/<attendee>/<file>", () => {
    expect(buildPhotoPath(event, attendee, "abc123", "png")).toBe(`${event}/${attendee}/abc123.png`);
  });

  it("recognizes only the attendee's own folder in their event", () => {
    expect(isOwnPhotoPath(`${event}/${attendee}/abc123.png`, event, attendee)).toBe(true);
    expect(isOwnPhotoPath(`${event}/c0000000-0000-4000-8000-000000000002/abc123.png`, event, attendee)).toBe(false);
    expect(isOwnPhotoPath(`e0000000-0000-4000-8000-000000000002/${attendee}/abc123.png`, event, attendee)).toBe(false);
    expect(isOwnPhotoPath(`${event}/${attendee}/../x.png`, event, attendee)).toBe(false);
    expect(isOwnPhotoPath(`${event}/${attendee}/a/b.png`, event, attendee)).toBe(false);
    expect(isOwnPhotoPath(null, event, attendee)).toBe(false);
    expect(isOwnPhotoPath("", event, attendee)).toBe(false);
  });
});

describe("scripts and markup in profile text (NET-02-3)", () => {
  const attack = `<script>alert("x")</script><img src=x onerror=alert(1)>`;

  it("keeps markup as inert text: nothing is stripped or interpreted on the server", () => {
    const result = parseProfileInput({ ...valid, name: "Sample <b>Attendee</b>", company: attack, bio: attack });
    expect(result.ok).toBe(true);
    if (result.ok) {
      // Stored exactly as typed; React escapes it when rendering (see profile-card.test.tsx).
      expect(result.data.bio).toBe(attack);
      expect(result.data.company).toBe(attack);
    }
  });

  it("counts the markup towards the bio limit", () => {
    const result = parseProfileInput({ ...valid, bio: attack.repeat(10) });
    expect(result.ok).toBe(false);
  });

  it("rejects script-like link URLs in any spelling", () => {
    for (const url of [
      "JaVaScRiPt:alert(1)",
      " javascript:alert(1)",
      "java\tscript:alert(1)",
      "vbscript:msgbox(1)",
      "data:text/html;base64,PHNjcmlwdD4=",
      "file:///etc/passwd",
      "blob:https://example.ph/1",
    ]) {
      const result = parseProfileInput({ ...valid, linkLabels: ["Link"], linkUrls: [url] });
      expect(result.ok, url).toBe(false);
    }
  });

  it("rejects an http(s) URL that carries markup characters", () => {
    for (const url of [
      "https://example.ph/<script>",
      'https://example.ph/"onclick="x',
      "https://example.ph/'x",
      "https://example.ph/a`b",
      "https://example.ph\\@evil.com",
    ]) {
      expect(parseProfileInput({ ...valid, linkLabels: ["Link"], linkUrls: [url] }).ok, url).toBe(false);
    }
  });

  it("rejects a label that comes without a URL even when the URL is a script", () => {
    expect(parseProfileInput({ ...valid, linkLabels: ["Click"], linkUrls: ["javascript:alert(1)"] }).ok).toBe(false);
  });

  it("drops script links that reached the database by other means when reading them back", () => {
    expect(
      readStoredLinks([
        { label: "x", url: "JaVaScRiPt:alert(1)" },
        { label: "y", url: "data:text/html,<b>" },
      ]),
    ).toEqual([]);
  });
});

describe("photo selection (before upload)", () => {
  it("accepts PNG, JPG and WebP up to 2 MB", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp", "IMAGE/PNG"]) {
      expect(checkPhotoSelection({ type, size: 1000 }), type).toBeNull();
    }
    expect(checkPhotoSelection({ type: "image/png", size: PHOTO_MAX_BYTES })).toBeNull();
  });

  it("explains what is wrong with the file", () => {
    expect(checkPhotoSelection({ type: "image/gif", size: 1000 })).toBe("Use a PNG, JPG or WebP image.");
    expect(checkPhotoSelection({ type: "", size: 1000 })).toBe("Use a PNG, JPG or WebP image.");
    expect(checkPhotoSelection({ type: "image/png", size: 0 })).toBe("This file is empty. Choose another photo.");
    expect(checkPhotoSelection({ type: "image/png", size: PHOTO_MAX_BYTES + 1 })).toBe(
      "The photo is larger than 2 MB (yours is 2.0 MB). Choose a smaller one.",
    );
    expect(checkPhotoSelection({ type: "image/png", size: 5.5 * 1024 * 1024 })).toMatch(/yours is 5\.5 MB/);
  });

  it("formats file sizes", () => {
    expect(formatFileSize(500)).toBe("1 KB");
    expect(formatFileSize(820 * 1024)).toBe("820 KB");
    expect(formatFileSize(1.5 * 1024 * 1024)).toBe("1.5 MB");
  });
});
