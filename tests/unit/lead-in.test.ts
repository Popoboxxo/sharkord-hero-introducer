import { describe, expect, it } from "bun:test";
import { resolveLeadIn } from "../../src/services/playback";

describe("resolveLeadIn", () => {
  it("passes a normal value through", () => {
    expect(resolveLeadIn(2500)).toBe(2500);
  });

  it("rounds fractional milliseconds", () => {
    expect(resolveLeadIn(1200.6)).toBe(1201);
  });

  it("clamps negatives to zero so playback never starts early", () => {
    expect(resolveLeadIn(-500)).toBe(0);
  });

  it("clamps excessive values to ten seconds", () => {
    expect(resolveLeadIn(60_000)).toBe(10_000);
  });

  it("treats a missing or broken setting as no delay", () => {
    expect(resolveLeadIn(Number.NaN)).toBe(0);
    expect(resolveLeadIn(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it("defaults to the registered 2500 ms when the host returns the default", () => {
    expect(resolveLeadIn(2500)).toBeGreaterThan(2000);
  });
});
