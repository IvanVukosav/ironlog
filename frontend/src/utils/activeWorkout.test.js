import { describe, expect, it } from "vitest";
import {
  AUTO_CLOSE_AFTER_MS,
  canMove,
  countSets,
  elapsedMs,
  findNextSet,
  formatClock,
  isEmptyWorkout,
  isPlanning,
  lastActivity,
  resumedClock,
  shouldAutoClose,
  splitDuration,
  summarizeWorkout,
  workoutToOpen,
} from "./activeWorkout";

const set = (id, weight, reps, extra = {}) => ({
  id,
  weight,
  reps,
  rpe: null,
  isWarmup: false,
  isDone: true,
  completedAt: null,
  ...extra,
});

const workout = (exercises, extra = {}) => ({
  id: 7,
  date: "2026-11-16T00:00:00.000Z",
  startedAt: null,
  finishedAt: null,
  exercises,
  ...extra,
});

describe("findNextSet", () => {
  it("is the first set not done yet, in exercise order", () => {
    const squat = {
      id: 1,
      name: "Čučanj",
      sets: [set(1, 140, 5), set(2, 140, 5, { isDone: false })],
    };
    const bench = { id: 2, name: "Bench", sets: [set(3, 100, 5, { isDone: false })] };
    expect(findNextSet(workout([squat, bench]))).toEqual({ exercise: squat, set: squat.sets[1] });
  });

  it("is null once everything is done", () => {
    expect(findNextSet(workout([{ id: 1, name: "Čučanj", sets: [set(1, 140, 5)] }]))).toBeNull();
    expect(findNextSet(workout([]))).toBeNull();
  });
});

describe("countSets", () => {
  it("counts the done sets and the plan", () => {
    const sets = [
      set(1, 60, 5, { isWarmup: true }),
      set(2, 140, 5),
      set(3, 140, 5, { isDone: false }),
    ];
    expect(countSets(workout([{ id: 1, name: "Čučanj", sets }]))).toEqual({
      done: 2,
      total: 3,
      planned: 1,
    });
  });
});

describe("lastActivity and shouldAutoClose", () => {
  const startedAt = "2026-11-16T17:00:00.000Z";
  const lastSetAt = "2026-11-16T18:10:00.000Z";
  const trained = workout(
    [
      {
        id: 1,
        name: "Čučanj",
        sets: [
          set(1, 140, 5, { completedAt: "2026-11-16T17:20:00.000Z" }),
          set(2, 140, 5, { completedAt: lastSetAt }),
          set(3, 140, 5, { isDone: false }),
        ],
      },
    ],
    { startedAt },
  );

  it("takes the latest done set, or the start", () => {
    expect(lastActivity(trained)).toBe(Date.parse(lastSetAt));
    expect(lastActivity(workout([], { startedAt }))).toBe(Date.parse(startedAt));
    expect(lastActivity(workout([]))).toBeNull();
  });

  it("closes a started workout left alone for hours, and nothing else", () => {
    const last = Date.parse(lastSetAt);
    expect(shouldAutoClose(trained, last + AUTO_CLOSE_AFTER_MS + 1)).toBe(true);
    expect(shouldAutoClose(trained, last + AUTO_CLOSE_AFTER_MS - 1)).toBe(false);
    expect(shouldAutoClose({ ...trained, startedAt: null }, last + 2 * AUTO_CLOSE_AFTER_MS)).toBe(
      false,
    );
    expect(
      shouldAutoClose({ ...trained, finishedAt: lastSetAt }, last + 2 * AUTO_CLOSE_AFTER_MS),
    ).toBe(false);
  });
});

describe("elapsedMs and resumedClock", () => {
  const minute = 60 * 1000;
  const startedAt = "2026-11-16T17:00:00.000Z";
  const at = (minutes) => Date.parse(startedAt) + minutes * minute;
  const iso = (minutes) => new Date(at(minutes)).toISOString();

  it("runs from the start, and not at all before it", () => {
    expect(elapsedMs(workout([], { startedAt }), at(10))).toBe(10 * minute);
    expect(elapsedMs(workout([]), at(10))).toBe(0);
  });

  it("stands still while paused, and leaves the earlier pauses out", () => {
    const paused = workout([], { startedAt, pausedAt: iso(20), pausedMs: 5 * minute });
    expect(elapsedMs(paused, at(21))).toBe(15 * minute);
    expect(elapsedMs(paused, at(90))).toBe(15 * minute);
  });

  it("carries on from where it was paused", () => {
    const paused = workout([], { startedAt, pausedAt: iso(20), pausedMs: 5 * minute });
    const change = resumedClock(paused, at(30));
    expect(change).toEqual({ pausedAt: null, pausedMs: 15 * minute });
    expect(elapsedMs({ ...paused, ...change }, at(31))).toBe(16 * minute);
    expect(resumedClock(workout([], { startedAt }), at(30))).toEqual({});
  });

  it("ends with the workout, or with the pause it was finished in", () => {
    expect(elapsedMs(workout([], { startedAt, finishedAt: iso(40) }), at(90))).toBe(40 * minute);
    const inPause = workout([], { startedAt, pausedAt: iso(30), finishedAt: iso(40) });
    expect(elapsedMs(inPause, at(90))).toBe(30 * minute);
  });

  it("is never negative, and takes a workout kept on the phone before there were pauses", () => {
    expect(elapsedMs(workout([], { startedAt, pausedMs: 9 * minute }), at(5))).toBe(0);
    expect(resumedClock(workout([], { startedAt, pausedAt: iso(5) }), at(6)).pausedMs).toBe(minute);
  });
});

describe("formatClock and splitDuration", () => {
  it("write minutes and seconds, and hours once there are any", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock((38 * 60 + 12) * 1000)).toBe("38:12");
    expect(formatClock((64 * 60 + 30) * 1000 + 999)).toBe("1:04:30");
    expect(formatClock(-5000)).toBe("0:00");
  });

  it("round a duration to whole minutes", () => {
    expect(splitDuration(64.5 * 60 * 1000)).toEqual({ hours: 1, minutes: 5 });
    expect(splitDuration(38 * 60 * 1000 + 20 * 1000)).toEqual({ hours: 0, minutes: 38 });
  });
});

describe("summarizeWorkout", () => {
  const squat = {
    id: 1,
    name: "Čučanj",
    sets: [
      set(1, 60, 5, { isWarmup: true }),
      set(2, 140, 5, { rpe: 8 }),
      set(3, 140, 5),
      set(4, 140, 5, { isDone: false }),
    ],
  };
  const bench = { id: 2, name: "Bench press", sets: [set(5, 100, 5)] };
  const rows = { id: 3, name: "Veslanje", sets: [set(6, 60, 10)] };
  const earlier = [
    // 150 × 4 is an e1RM of 163,6 by Brzycki and this workout's 140 × 5 @ 8 is 168. The second
    // set is this workout's own, which does not count as earlier.
    {
      name: "Čučanj",
      sets: [
        { ...set(10, 150, 4), workoutId: 2 },
        { ...set(2, 140, 5, { rpe: 8 }), workoutId: 7 },
      ],
    },
    // e1RM 112.5 by Brzycki, the same as this workout's best: no record.
    { name: "Bench press", sets: [{ ...set(11, 100, 5), workoutId: 3 }] },
  ];

  it("counts the done working sets and their weight, and the plan left undone", () => {
    const summary = summarizeWorkout(workout([squat, bench, rows]), earlier, "brzycki");
    expect(summary.workingSets).toBe(4);
    expect(summary.volume).toBe(140 * 5 * 2 + 100 * 5 + 60 * 10);
    expect(summary.plannedLeft).toBe(1);
  });

  it("names the exercises that beat their earlier best, by how much", () => {
    const { records } = summarizeWorkout(workout([squat, bench, rows]), earlier, "brzycki");
    expect(records.map((record) => record.name)).toEqual(["Čučanj"]);
    expect(records[0].e1rm).toBeCloseTo(168, 5);
    expect(records[0].gain).toBeCloseTo(168 - (150 * 36) / 33, 5);
  });
});

describe("canMove", () => {
  it("moves only a workout that hasn't started", () => {
    expect(canMove(workout([{ id: 1, sets: [set(1, null, 5, { isDone: false })] }]))).toBe(true);
    expect(canMove(workout([]))).toBe(true);
  });

  it("keeps a workout with a set done, a start or an end where it is", () => {
    expect(canMove(workout([{ id: 1, sets: [set(1, 100, 5)] }]))).toBe(false);
    expect(canMove(workout([], { startedAt: "2026-11-16T17:00:00.000Z" }))).toBe(false);
    expect(canMove(workout([], { finishedAt: "2026-11-16T18:00:00.000Z" }))).toBe(false);
  });

  it("has nothing to move without a workout", () => {
    expect(canMove(null)).toBe(false);
    expect(canMove(undefined)).toBe(false);
  });
});

describe("isPlanning", () => {
  const TODAY = "2026-11-16";
  const plan = (extra) => workout([{ id: 1, sets: [set(1, null, 5, { isDone: false })] }], extra);

  it("makes a plan made with Složi trening, on any day, until it starts", () => {
    expect(isPlanning(plan({ isPlan: true }), TODAY, TODAY)).toBe(true);
    expect(isPlanning(plan({ isPlan: true }), "2026-11-15", TODAY)).toBe(true);
  });

  it("makes any workout on a day to come a plan", () => {
    expect(isPlanning(plan({ isPlan: false }), "2026-11-17", TODAY)).toBe(true);
  });

  it("logs a workout of today or a day gone by that wasn't made as a plan", () => {
    expect(isPlanning(plan({ isPlan: false }), TODAY, TODAY)).toBe(false);
    expect(isPlanning(plan({}), "2026-11-15", TODAY)).toBe(false);
  });

  it("stops planning once the workout starts", () => {
    const started = plan({ isPlan: true, startedAt: "2026-11-16T17:00:00.000Z" });
    expect(isPlanning(started, TODAY, TODAY)).toBe(false);
    const oneDone = workout([{ id: 1, sets: [set(1, 100, 5)] }], { isPlan: true });
    expect(isPlanning(oneDone, TODAY, TODAY)).toBe(false);
    expect(isPlanning(null, TODAY, TODAY)).toBe(false);
  });
});

describe("workoutToOpen", () => {
  const STARTED = "2026-11-16T08:00:00.000Z";
  const FINISHED = "2026-11-16T09:00:00.000Z";
  const morning = { id: 1, startedAt: STARTED, finishedAt: FINISHED };
  const running = { id: 2, startedAt: STARTED, finishedAt: null };
  const plan = { id: 3, startedAt: null, finishedAt: null };
  const evening = { id: 4, startedAt: STARTED, finishedAt: FINISHED };

  it("opens the workout under way before a newer plan", () => {
    expect(workoutToOpen([morning, running, plan])).toBe(running);
  });

  it("opens the newest not finished when none is under way", () => {
    expect(workoutToOpen([plan, morning, { ...plan, id: 5 }]).id).toBe(5);
  });

  it("opens the newest once all are finished", () => {
    expect(workoutToOpen([morning, evening])).toBe(evening);
  });

  it("opens the only one, and nothing on a day without any", () => {
    expect(workoutToOpen([morning])).toBe(morning);
    expect(workoutToOpen([])).toBeNull();
  });
});

describe("isEmptyWorkout", () => {
  const empty = { exercises: [], name: null, notes: null, startedAt: null, finishedAt: null };

  it("knows a workout nothing was put into", () => {
    expect(isEmptyWorkout(empty)).toBe(true);
    expect(isEmptyWorkout({ ...empty, name: "", notes: "" })).toBe(true);
  });

  it("keeps any exercise, name, note or start as something put in", () => {
    expect(isEmptyWorkout({ ...empty, exercises: [{ id: 1, sets: [] }] })).toBe(false);
    expect(isEmptyWorkout({ ...empty, name: "Večer" })).toBe(false);
    expect(isEmptyWorkout({ ...empty, notes: "lagano" })).toBe(false);
    expect(isEmptyWorkout({ ...empty, startedAt: "2026-12-18T08:00:00.000Z" })).toBe(false);
    expect(isEmptyWorkout({ ...empty, finishedAt: "2026-12-18T09:00:00.000Z" })).toBe(false);
  });
});
