import { describe, expect, it } from "vitest";

import { formatCount, formatPercentValue, percentWithOneDecimal } from "./numbers";

describe("formatCount", () => {
  it("uses thousands separators", () => {
    expect(formatCount(0)).toBe("0");
    expect(formatCount(999)).toBe("999");
    expect(formatCount(1000)).toBe("1,000");
    expect(formatCount(5012)).toBe("5,012");
    expect(formatCount(1234567)).toBe("1,234,567");
  });

  it("never shows NaN or Infinity", () => {
    expect(formatCount(Number.NaN)).toBe("0");
    expect(formatCount(Number.POSITIVE_INFINITY)).toBe("0");
  });
});

describe("formatPercentValue", () => {
  it("always shows one decimal place", () => {
    expect(formatPercentValue(62.5)).toBe("62.5%");
    expect(formatPercentValue(40)).toBe("40.0%");
    expect(formatPercentValue(0)).toBe("0.0%");
    expect(formatPercentValue(100)).toBe("100.0%");
    expect(formatPercentValue(33.333)).toBe("33.3%");
  });

  it("shows a dash when there is nothing to divide by", () => {
    expect(formatPercentValue(null)).toBe("–");
    expect(formatPercentValue(Number.NaN)).toBe("–");
  });
});

describe("percentWithOneDecimal", () => {
  it("rounds to one decimal", () => {
    expect(percentWithOneDecimal(5, 8)).toBe(62.5);
    expect(percentWithOneDecimal(2, 5)).toBe(40);
    expect(percentWithOneDecimal(1, 3)).toBe(33.3);
    expect(percentWithOneDecimal(2, 3)).toBe(66.7);
    expect(percentWithOneDecimal(1, 8)).toBe(12.5);
  });

  it("is null when the whole is 0 or the input is not a number", () => {
    expect(percentWithOneDecimal(0, 0)).toBeNull();
    expect(percentWithOneDecimal(3, 0)).toBeNull();
    expect(percentWithOneDecimal(Number.NaN, 4)).toBeNull();
  });

  it("never overstates: 100.0% means all, 0.0% means none", () => {
    expect(percentWithOneDecimal(9999, 10000)).toBe(99.9);
    expect(percentWithOneDecimal(99999, 100000)).toBe(99.9);
    expect(percentWithOneDecimal(1, 10000)).toBe(0.1);
    expect(percentWithOneDecimal(10000, 10000)).toBe(100);
    expect(percentWithOneDecimal(0, 10000)).toBe(0);
  });

  it("stays within 0-100", () => {
    expect(percentWithOneDecimal(12, 10)).toBe(100);
    expect(percentWithOneDecimal(-3, 10)).toBe(0);
  });
});
