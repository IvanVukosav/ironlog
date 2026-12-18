import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  keepWorkouts,
  keptWorkouts,
  localExercise,
  localExerciseChange,
  localFinish,
  localProgramDay,
  localSet,
  localSetChange,
  localSets,
  localWorkout,
  localWorkoutChange,
  withCompletedAt,
} from "./offlineWorkout";

const NOW = "2026-11-20T17:04:00.000Z";
const set = (id, fields = {}) => ({
  id,
  weight: 100,
  reps: 5,
  rpe: 8,
  isWarmup: false,
  isDrop: false,
  isDone: true,
  completedAt: NOW,
  order: 0,
  exerciseId: 10,
  ...fields,
});
const bench = { id: 10, name: "Bench press", order: 0, sets: [set(1), set(2, { order: 1 })] };
const workout = { ...localWorkout("2026-11-20", 7), exercises: [bench] };

describe("a set worked out without a connection", () => {
  it("reads what was typed the way the server does", () => {
    expect(
      localSet(bench, { weight: "102,5", reps: "5", rpe: "", isWarmup: false }, -1, NOW),
    ).toEqual({
      id: -1,
      weight: 102.5,
      reps: 5,
      rpe: null,
      isWarmup: false,
      isDrop: false,
      isDone: true,
      completedAt: NOW,
      backoffPercent: null,
      order: 2,
      exerciseId: 10,
    });
    const planned = localSet(bench, { weight: 60, reps: 10, rpe: 9, isDone: false }, -2, NOW);
    expect([planned.isDone, planned.completedAt, planned.rpe]).toEqual([false, null, 9]);
    expect(
      localSet(bench, { weight: 60, reps: 10, isWarmup: true, isDrop: true }, -3, NOW).isDrop,
    ).toBe(false);
  });

  it("is ticked off, with the moment, or back", () => {
    const planned = set(3, { isDone: false, completedAt: null });
    expect(localSetChange(planned, { isDone: true }, NOW)).toMatchObject({
      isDone: true,
      completedAt: NOW,
    });
    expect(localSetChange(set(3), { isDone: false }, NOW)).toMatchObject({
      isDone: false,
      completedAt: null,
    });
    expect(localSetChange(set(3), { weight: "105" }, "later")).toMatchObject({
      weight: 105,
      completedAt: NOW,
    });
  });

  it("goes in at the start or the end, all of the exercise's sets coming back in order", () => {
    const start = localSets(bench, [{ weight: 40, reps: 8, isWarmup: true }], "start", [-4], NOW);
    expect(start.map((s) => [s.id, s.order])).toEqual([
      [-4, 0],
      [1, 1],
      [2, 2],
    ]);
    const end = localSets(
      bench,
      [
        { weight: 80, reps: 8 },
        { weight: 60, reps: 8 },
      ],
      "end",
      [-5, -6],
      NOW,
    );
    expect(end.map((s) => s.id)).toEqual([1, 2, -5, -6]);
  });

  it("is saved later with the moment it was done", () => {
    expect(withCompletedAt({ weight: 100, reps: 5 }, NOW)).toEqual({
      weight: 100,
      reps: 5,
      completedAt: NOW,
    });
    expect(withCompletedAt({ weight: 100, reps: 5, isDone: false }, NOW)).toEqual({
      weight: 100,
      reps: 5,
      isDone: false,
    });
  });
});

describe("a back-off set without a connection", () => {
  it("keeps its percentage, and loses it when its weight is changed by hand", () => {
    const backoff = localSet(bench, { weight: 132.5, reps: 5, backoffPercent: 20 }, -4, NOW);
    expect(backoff.backoffPercent).toBe(20);
    expect(localSetChange(backoff, { weight: 125, backoffPercent: null }, NOW)).toMatchObject({
      weight: 125,
      backoffPercent: null,
    });
  });

  it("comes in with a program day like the server takes it", () => {
    let next = 0;
    const day = [
      {
        name: "Čučanj",
        sets: [
          { weight: 165, reps: 1, rpe: 8, isDone: false },
          { weight: 132.5, reps: 5, rpe: null, backoffPercent: 20, isDone: false },
        ],
      },
    ];
    const { answer } = localProgramDay(workout, null, day, () => --next);
    expect(answer.exercises[1].sets.map((s) => s.backoffPercent)).toEqual([null, 20]);
  });
});

describe("a workout worked out without a connection", () => {
  it("is made, named and noted like the server does it", () => {
    expect(localWorkout("2026-11-20", -1)).toMatchObject({
      id: -1,
      date: "2026-11-20T00:00:00.000Z",
      startedAt: null,
      exercises: [],
    });
    expect(localWorkoutChange(workout, { name: "  Push dan " })).toMatchObject({
      id: 7,
      name: "Push dan",
    });
    expect("exercises" in localWorkoutChange(workout, { notes: "" })).toBe(false);
    expect(localWorkoutChange(workout, { pausedAt: NOW, pausedMs: 5000 })).toMatchObject({
      pausedAt: NOW,
      pausedMs: 5000,
    });
    expect(localExercise(workout, " Čučanj ", -2)).toMatchObject({
      id: -2,
      name: "Čučanj",
      order: 1,
      workoutId: 7,
      sets: [],
    });
    expect(localExerciseChange(bench, { supersetGroup: " A " })).toMatchObject({
      id: 10,
      supersetGroup: "A",
    });
  });

  it("finishes without the sets never done, and without an exercise they leave empty", () => {
    const plan = { id: 11, name: "Čučanj", sets: [set(5, { isDone: false, exerciseId: 11 })] };
    const half = { ...bench, sets: [set(1), set(2, { isDone: false })] };
    const empty = { id: 12, name: "Zgibovi", sets: [] };
    const finished = localFinish({ ...workout, exercises: [half, plan, empty] }, NOW);
    expect(finished.finishedAt).toBe(NOW);
    expect(finished.exercises.map((e) => [e.name, e.sets.map((s) => s.id)])).toEqual([
      ["Bench press", [1]],
      ["Zgibovi", []],
    ]);
  });

  it("takes a program day like the server: sets for an exercise already there go at its end", () => {
    let next = 0;
    const newId = () => --next;
    const day = [
      {
        name: "bench press",
        supersetGroup: "A",
        sets: [{ weight: 80, reps: 8, rpe: 8, isDone: false }],
      },
      {
        name: "Čučanj",
        supersetGroup: "A",
        sets: [
          { weight: 120, reps: 5, isDone: false },
          { weight: 120, reps: 5, isDone: false },
        ],
      },
    ];
    const { answer, creates } = localProgramDay(workout, { id: 3, week: 2, day: 1 }, day, newId);
    expect([answer.programId, answer.programWeek, answer.programDay]).toEqual([3, 2, 1]);
    expect(
      answer.exercises.map((e) => [e.id, e.name, e.supersetGroup ?? null, e.sets.map((s) => s.id)]),
    ).toEqual([
      [10, "Bench press", null, [1, 2, -1]],
      [-2, "Čučanj", "A", [-3, -4]],
    ]);
    expect(answer.exercises[0].sets[2]).toMatchObject({
      weight: 80,
      isDone: false,
      completedAt: null,
      order: 2,
    });
    expect(creates).toEqual({
      kind: "programDay",
      exercises: [
        { name: "bench press", id: null, setIds: [-1] },
        { name: "Čučanj", id: -2, setIds: [-3, -4] },
      ],
    });
  });
});

describe("the day kept on the phone", () => {
  beforeEach(() => {
    const data = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (key) => (data.has(key) ? data.get(key) : null),
      setItem: (key, value) => data.set(key, String(value)),
      removeItem: (key) => data.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the last seven days opened, a day without a workout too", () => {
    expect(keptWorkouts("2026-11-20")).toBeUndefined();
    keepWorkouts("2026-11-20", [workout]);
    keepWorkouts("2026-11-19", []);
    expect(keptWorkouts("2026-11-20")).toEqual([workout]);
    expect(keptWorkouts("2026-11-19")).toEqual([]);
    for (let day = 10; day <= 16; day += 1) keepWorkouts(`2026-11-${day}`, []);
    expect(keptWorkouts("2026-11-20")).toBeUndefined();
    expect(keptWorkouts("2026-11-16")).toEqual([]);
  });

  it("reads a day kept while it held one workout, or none, as a list", () => {
    const oneWorkoutDays = { "2026-11-20": workout, "2026-11-19": null };
    localStorage.setItem("ironlog-workout-days", JSON.stringify(oneWorkoutDays));
    expect(keptWorkouts("2026-11-20")).toEqual([workout]);
    expect(keptWorkouts("2026-11-19")).toEqual([]);
  });
});

describe("a plan without a weight, without a connection", () => {
  it("keeps a planned set's empty weight as none, like the server", () => {
    const planned = localSet(bench, { weight: "", reps: "8", rpe: "", isDone: false }, -1, NOW);
    expect([planned.weight, planned.reps, planned.isDone]).toEqual([null, 8, false]);
    expect(localSetChange(set(1, { isDone: false }), { weight: "" }, NOW).weight).toBeNull();
  });

  it("makes a workout a plan only when asked to", () => {
    expect(localWorkout("2026-11-20", -1).isPlan).toBe(false);
    expect(localWorkout("2026-11-20", -1, true).isPlan).toBe(true);
  });

  it("loads a program day's set without a weight as a plan, even when sent as done", () => {
    let next = 0;
    const newId = () => --next;
    const day = [{ name: "Zgibovi", sets: [{ weight: null, reps: 8, isDone: true }] }];
    const { answer } = localProgramDay(workout, null, day, newId);
    const pullUp = answer.exercises.find((exercise) => exercise.name === "Zgibovi");
    expect(pullUp.sets.map((s) => [s.weight, s.isDone])).toEqual([[null, false]]);
  });
});
