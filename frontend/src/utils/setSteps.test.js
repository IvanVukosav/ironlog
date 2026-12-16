import { describe, expect, it } from "vitest";
import { formStart, REPS_START, RPE_START, WEIGHT_START_KG } from "./setSteps";

const set = (weight, reps) => ({ weight, reps, rpe: 9 });

describe("formStart", () => {
  it("starts at today's last working set, before last time's", () => {
    expect(formStart(set(112.5, 4), [set(110, 6)])).toEqual({
      weight: 112.5,
      reps: 4,
      rpe: RPE_START,
    });
  });

  it("starts at last time's first working set when today has none", () => {
    expect(formStart(undefined, [set(110, 6), set(100, 8)])).toMatchObject({
      weight: 110,
      reps: 6,
    });
  });

  it("starts at the empty bar for an exercise never done", () => {
    expect(formStart(undefined, [])).toEqual({
      weight: WEIGHT_START_KG,
      reps: REPS_START,
      rpe: RPE_START,
    });
  });

  it("starts at the empty bar after a planned set without a weight, with its reps", () => {
    expect(formStart(set(null, 8), [])).toMatchObject({ weight: WEIGHT_START_KG, reps: 8 });
  });

  it("keeps a weight of 0, a bodyweight set", () => {
    expect(formStart(set(0, 12), []).weight).toBe(0);
  });
});
