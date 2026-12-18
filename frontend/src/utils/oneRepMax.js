import { parseDecimal } from "./numbers";
import { CHART_MAX_REPS_TO_FAILURE, percentAtRepsToFailure } from "./rpeChart";

const RPE_SCALE_MAX = 10;
const TIMELINE_DECIMAL_PLACES = 1;
// The most reps to failure where an e1RM is still a fair guess. Past it the e1RM is still worked
// out and counted, but shown as rough ("≈").
export const MAX_RELIABLE_REPS_TO_FAILURE = 15;

// Every e1RM formula the app offers. Adding one here is all it takes: Settings lists it and
// every e1RM uses it when picked. `maxReps` is the most reps the formula takes at all (Brzycki
// divides by zero at 37); without one it has no end.
export const E1RM_FORMULAS = {
  epley: { label: "Epley", estimate: (weight, reps) => weight * (1 + reps / 30) },
  brzycki: {
    label: "Brzycki",
    estimate: (weight, reps) => (weight * 36) / (37 - reps),
    maxReps: 36,
  },
  lombardi: { label: "Lombardi", estimate: (weight, reps) => weight * reps ** 0.1 },
  // The RPE chart (utils/rpeChart.js), the same one a program's RPE sets get their weight from.
  rts: {
    label: "RTS",
    estimate: (weight, reps) => (weight * 100) / percentAtRepsToFailure(reps),
    maxReps: CHART_MAX_REPS_TO_FAILURE,
  },
};
export const DEFAULT_E1RM_FORMULA = "brzycki";

export function calculateOneRepMax(weight, reps, formula) {
  const { estimate } = E1RM_FORMULAS[formula] ?? E1RM_FORMULAS[DEFAULT_E1RM_FORMULA];
  return estimate(weight, reps);
}

// The reps done plus those the RPE says were left in reserve. A set without an RPE counts as
// taken to failure.
export function repsToFailure(reps, rpe) {
  const effectiveRpe = Number.isFinite(rpe) ? rpe : RPE_SCALE_MAX;
  return reps + RPE_SCALE_MAX - effectiveRpe;
}

// The most reps to failure `formula` takes at all: Infinity for one without an end.
export function formulaMaxReps(formula) {
  return (E1RM_FORMULAS[formula] ?? E1RM_FORMULAS[DEFAULT_E1RM_FORMULA]).maxReps ?? Infinity;
}

// Null for a set without a weight (0 kg, or none yet in a plan): nothing was lifted to estimate
// from. Null too below one rep to failure, and past what the formula takes at all (formulaMaxReps).
export function calculateEstimatedOneRepMax(weight, reps, rpe, formula) {
  if (!(weight > 0)) return null;
  const toFailure = repsToFailure(reps, rpe);
  if (toFailure < 1 || toFailure > formulaMaxReps(formula)) return null;
  return calculateOneRepMax(weight, toFailure, formula);
}

// An e1RM from more than MAX_RELIABLE_REPS_TO_FAILURE reps to failure is only a rough guess.
export function isRoughEstimate(reps, rpe) {
  return repsToFailure(reps, rpe) > MAX_RELIABLE_REPS_TO_FAILURE;
}

export const MIN_RPE = 1;
export const MAX_RPE = RPE_SCALE_MAX;

// The e1RM for what is typed in Kalkulator ("102,5" with a comma too), worked out the way a set
// in Trening gets its own. Null until there is a weight, a whole number of reps from 1 and an RPE
// from 1 to 10 or none; then { e1rm, isRough }, with e1rm null past what the formula takes.
export function estimateFromText(weightText, repsText, rpeText, formula) {
  const weight = parseDecimal(weightText);
  const reps = parseDecimal(repsText);
  const rpe = rpeText.trim() === "" ? null : parseDecimal(rpeText);
  if (!(weight > 0) || !Number.isInteger(reps) || reps < 1) return null;
  if (rpe !== null && !(rpe >= MIN_RPE && rpe <= MAX_RPE)) return null;
  return {
    e1rm: calculateEstimatedOneRepMax(weight, reps, rpe, formula),
    isRough: isRoughEstimate(reps, rpe),
  };
}

export function findBestSetByE1rm(sets, formula) {
  return sets
    .filter((set) => !set.isWarmup)
    .reduce((best, set) => {
      const e1rm = calculateEstimatedOneRepMax(set.weight, set.reps, set.rpe, formula);
      if (e1rm !== null && (!best || e1rm > best.e1rm)) {
        return { ...set, e1rm };
      }
      return best;
    }, null);
}

// Best e1RM per session date, oldest first, flagging sessions that beat every
// earlier one (the first session is the baseline, not a PR).
export function buildE1rmTimeline(sets, formula) {
  const bestByTime = new Map();
  for (const set of sets) {
    if (set.isWarmup) continue;
    const e1rm = calculateEstimatedOneRepMax(set.weight, set.reps, set.rpe, formula);
    if (e1rm === null) continue;
    const time = new Date(set.date).getTime();
    if (!bestByTime.has(time) || e1rm > bestByTime.get(time)) bestByTime.set(time, e1rm);
  }

  let runningBest = null;
  return [...bestByTime.entries()]
    .sort(([timeA], [timeB]) => timeA - timeB)
    .map(([time, e1rm]) => {
      const isPr = runningBest !== null && e1rm > runningBest;
      runningBest = runningBest === null ? e1rm : Math.max(runningBest, e1rm);
      return { time, e1rm: parseFloat(e1rm.toFixed(TIMELINE_DECIMAL_PLACES)), isPr };
    });
}
