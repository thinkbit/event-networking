import { afterEach, describe, expect, it, vi } from "vitest";

import { register } from "./instrumentation";

describe("instrumentation register()", () => {
  const originalRuntime = process.env.NEXT_RUNTIME;
  afterEach(() => {
    if (originalRuntime === undefined) delete process.env.NEXT_RUNTIME;
    else process.env.NEXT_RUNTIME = originalRuntime;
  });

  it("makes the server console mask emails, phone numbers and tokens", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    const lines: string[] = [];
    const original = console.error;
    // Capture what reaches the real sink, after redaction.
    console.error = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
    try {
      const before = console.error;
      await register();
      expect(console.error).not.toBe(before);
      console.error("sign-in failed for sample.attendee01@example.com, phone 0917 123 4567, Bearer abcdEFGH12345678");
    } finally {
      console.error = original;
    }
    expect(lines.join("\n")).not.toMatch(/example\.com|0917 123|abcdEFGH/);
    vi.restoreAllMocks();
  });
});
