// How far one tap on − or + moves a set's weight, reps and RPE, and where an empty field starts,
// so the form in Trening and a set's sheet step the same way.
export const WEIGHT_STEP_KG = 2.5;
// The empty bar: the weight to start at when there is no earlier set to start from.
export const WEIGHT_START_KG = 20;
export const REPS_STEP = 1;
export const REPS_START = 5;
export const RPE_STEP = 0.5;
export const RPE_START = 8;

/**
 * Where the empty form starts: at the exercise's last working set today, or else at the first one
 * of last time (`lastTime`, its working sets), since the next set is usually close to it.
 */
export function formStart(lastWorkingSet, lastTime) {
  const model = lastWorkingSet ?? lastTime[0];
  return {
    weight: model?.weight ?? WEIGHT_START_KG,
    reps: model?.reps ?? REPS_START,
    rpe: RPE_START,
  };
}
