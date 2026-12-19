import { describe, it, expect } from "vitest";
import { describeTimeTaken } from "../timeTaken";

describe("describeTimeTaken", () => {
  it("is nothing when no time was recorded", () => {
    expect(describeTimeTaken(null, 20)).toBeNull();
    expect(describeTimeTaken(undefined, 20)).toBeNull();
    expect(describeTimeTaken(0, 20)).toBeNull();
    expect(describeTimeTaken(Number.NaN, 20)).toBeNull();
  });

  it("sets the time against what was allowed", () => {
    expect(describeTimeTaken(18, 20)).toEqual({ text: "18 min of 20 min allowed", over: false });
    expect(describeTimeTaken(20, 20)).toEqual({ text: "20 min of 20 min allowed", over: false });
    expect(describeTimeTaken(1, 20)).toEqual({ text: "1 min of 20 min allowed", over: false });
  });

  it("says by how much a child went past the limit; the work itself is not refused", () => {
    expect(describeTimeTaken(26, 20)).toEqual({ text: "26 min, 6 min over the 20 allowed", over: true });
    expect(describeTimeTaken(21, 20)).toEqual({ text: "21 min, 1 min over the 20 allowed", over: true });
  });

  it("reads hours and days for a child who came back much later", () => {
    expect(describeTimeTaken(150, 20)).toEqual({ text: "2.5 hours, 2.2 hours over the 20 allowed", over: true });
    expect(describeTimeTaken(2880, 20)).toEqual({ text: "2 days, 47.7 hours over the 20 allowed", over: true });
    expect(describeTimeTaken(3000, 20)).toEqual({ text: "2.1 days, 2.1 days over the 20 allowed", over: true });
  });

  it("stands alone when the assignment carries no time allowed", () => {
    expect(describeTimeTaken(18, null)).toEqual({ text: "18 min", over: false });
    expect(describeTimeTaken(90, undefined)).toEqual({ text: "1.5 hours", over: false });
  });
});
