const express = require("express");
const router = express.Router();
const { getDayRange, getWeekRange, getMonthRange, getYearRange } = require("../utils/dateRange");
const {
  parseId,
  parsePositiveInt,
  parseDateKey,
  parseYearMonth,
  parseSet,
  parseSetChange,
  parseBoolean,
  refuseDoneWithoutWeight,
  parseOptionalDateTime,
  parseDurationMs,
} = require("../utils/validate");
const { DONE_SET, TRAINED_WORKOUT } = require("../utils/doneSets");
const { HttpError } = require("../utils/errorHandler");

const RANGE_GETTERS = { month: getMonthRange, year: getYearRange };
// The most workouts /trained answers with.
const MAX_TRAINED = 50;
const WORKOUT_INCLUDE = {
  exercises: {
    orderBy: { order: "asc" },
    include: { sets: { orderBy: { order: "asc" } } },
  },
};
const prisma = require("../prisma/client");

router.get("/", async (req, res) => {
  const { date, limit } = req.query;
  if (limit) {
    const workouts = await prisma.workout.findMany({
      take: parsePositiveInt(limit, "limit"),
      orderBy: { date: "desc" },
      include: { exercises: { orderBy: { order: "asc" } } },
    });
    return res.json(workouts);
  }
  const workouts = await prisma.workout.findMany({
    where: date ? { date: getDayRange(parseDateKey(date)) } : undefined,
    include: WORKOUT_INCLUDE,
  });
  res.json(workouts);
});

// The trained workouts, newest first, each with only its done sets (and the exercises that have
// any): what "Ponovi trening" offers to do again. `limit` is how many at a time, at most
// MAX_TRAINED; `after` (a workout's id, the last one shown) answers the ones older than it.
router.get("/trained", async (req, res) => {
  const limit = Math.min(parsePositiveInt(req.query.limit, "limit"), MAX_TRAINED);
  const after = req.query.after === undefined ? null : parseId(req.query.after);
  const workouts = await prisma.workout.findMany({
    where: TRAINED_WORKOUT,
    take: limit,
    ...(after ? { cursor: { id: after }, skip: 1 } : {}),
    orderBy: [{ date: "desc" }, { id: "desc" }],
    include: {
      exercises: {
        where: { sets: { some: DONE_SET } },
        orderBy: { order: "asc" },
        include: { sets: { where: DONE_SET, orderBy: { order: "asc" } } },
      },
    },
  });
  res.json(workouts);
});

// The trained days of the week, for the week strip.
router.get("/week", async (req, res) => {
  const workouts = await prisma.workout.findMany({
    where: { date: getWeekRange(parseDateKey(req.query.date)), ...TRAINED_WORKOUT },
    select: { date: true, name: true },
  });
  res.json(workouts);
});

router.get("/count", async (req, res) => {
  const { range, date } = req.query;
  const getRange = RANGE_GETTERS[range];
  if (!getRange) {
    return res.status(400).json({ error: "Invalid range" });
  }
  const count = await prisma.workout.count({
    where: { date: getRange(parseDateKey(date)), ...TRAINED_WORKOUT },
  });
  res.json({ count });
});

router.get("/month", async (req, res) => {
  const { year, month } = parseYearMonth(req.query);
  const workouts = await prisma.workout.findMany({
    where: { date: getMonthRange(Date.UTC(year, month - 1, 1)) },
    select: { date: true, name: true },
  });
  res.json(workouts);
});

// `isPlan: true` makes it a plan ("Složi trening"): the sets typed into it are planned until it
// starts.
router.post("/", async (req, res) => {
  const { date, name, isPlan } = req.body ?? {};
  const workout = await prisma.workout.create({
    data: {
      date: new Date(parseDateKey(date)),
      name: name?.trim() || null,
      isPlan: isPlan === undefined ? false : parseBoolean(isPlan, "isPlan"),
    },
  });
  res.json(workout);
});

// Moves a workout that hasn't started to another day. Until a day can hold more than one
// workout, a day that already has one refuses it.
router.post("/:id/move", async (req, res) => {
  const workoutId = parseId(req.params.id);
  const date = new Date(parseDateKey(req.body?.date));
  const workout = await prisma.workout.findUnique({ where: { id: workoutId } });
  if (!workout) throw new HttpError(404, "Not found");
  const doneSets = await prisma.set.count({ where: { ...DONE_SET, exercise: { workoutId } } });
  if (workout.startedAt || workout.finishedAt || doneSets > 0) {
    throw new HttpError(409, "A workout that has started can't be moved");
  }
  const taken = await prisma.workout.count({
    where: { date: getDayRange(date.getTime()), id: { not: workoutId } },
  });
  if (taken > 0) throw new HttpError(409, "That day already has a workout");

  // A workout moved is a plan wherever it goes, so it is still made, not logged, there.
  const moved = await prisma.workout.update({
    where: { id: workoutId },
    data: { date, isPlan: true },
    include: WORKOUT_INCLUDE,
  });
  res.json(moved);
});

router.patch("/:id", async (req, res) => {
  // Only touch the fields that were sent, so saving notes keeps the name and vice versa.
  const body = req.body ?? {};
  const data = {};
  if ("name" in body) data.name = body.name?.trim() || null;
  if ("notes" in body) data.notes = body.notes?.trim() || null;
  if ("startedAt" in body) data.startedAt = parseOptionalDateTime(body.startedAt, "startedAt");
  if ("finishedAt" in body) data.finishedAt = parseOptionalDateTime(body.finishedAt, "finishedAt");
  if ("pausedAt" in body) data.pausedAt = parseOptionalDateTime(body.pausedAt, "pausedAt");
  if ("pausedMs" in body) data.pausedMs = parseDurationMs(body.pausedMs, "pausedMs");
  const workout = await prisma.workout.update({ where: { id: parseId(req.params.id) }, data });
  res.json(workout);
});

// Ends a workout. The sets that stayed a plan are deleted, and so is an exercise they leave
// empty; then the end is saved. It is now, unless the body names the moment (a workout that
// closed itself ends at its last done set). Answers the whole workout.
router.post("/:id/finish", async (req, res) => {
  const workoutId = parseId(req.params.id);
  const finishedAt = req.body?.finishedAt
    ? parseOptionalDateTime(req.body.finishedAt, "finishedAt")
    : new Date();
  const workout = await prisma.$transaction(async (tx) => {
    const planned = await tx.set.findMany({
      where: { isDone: false, exercise: { workoutId } },
      select: { id: true, exerciseId: true },
    });
    if (planned.length > 0) {
      await tx.set.deleteMany({ where: { id: { in: planned.map((set) => set.id) } } });
      const emptied = [...new Set(planned.map((set) => set.exerciseId))];
      await tx.exercise.deleteMany({ where: { id: { in: emptied }, sets: { none: {} } } });
    }
    return tx.workout.update({
      where: { id: workoutId },
      data: { finishedAt },
      include: WORKOUT_INCLUDE,
    });
  });
  res.json(workout);
});

// Exercises and sets go with the workout (onDelete: Cascade in the schema).
router.delete("/:id", async (req, res) => {
  await prisma.workout.delete({ where: { id: parseId(req.params.id) } });
  res.json({ success: true });
});

// Adds several exercises with their sets at once (used when loading a program day).
// Sets for an exercise already in the workout are appended to it instead of
// creating a duplicate card. Optionally tags the workout with its program day.
// A set with `isDone: false` is a plan, to be ticked off as it is done, and so is a set without a
// weight (a program day's with no e1RM to work one out from). A new exercise takes its
// `supersetGroup` along; one already there keeps its own.
router.post("/:id/exercises/bulk", async (req, res) => {
  const { exercises, program } = req.body ?? {};
  if (
    !Array.isArray(exercises) ||
    exercises.some((exercise) => !exercise.name?.trim() || !Array.isArray(exercise.sets))
  ) {
    return res.status(400).json({ error: "exercises must be an array of { name, sets }" });
  }

  const workoutId = parseId(req.params.id);
  const workout = await prisma.$transaction(async (tx) => {
    const existing = await tx.exercise.findMany({
      where: { workoutId },
      include: { _count: { select: { sets: true } } },
    });
    const existingByName = new Map(
      existing.map((exercise) => [exercise.name.toLowerCase(), exercise]),
    );
    let nextOrder = existing.length;

    for (const { name, sets, supersetGroup } of exercises) {
      const setData = (startOrder) =>
        sets.map((set, index) => {
          const backoff = parseFloat(set.backoffPercent);
          const weight = parseFloat(set.weight);
          const hasWeight = Number.isFinite(weight);
          return {
            weight: hasWeight ? weight : null,
            reps: parseInt(set.reps) || 0,
            rpe: Number.isFinite(parseFloat(set.rpe)) ? parseFloat(set.rpe) : null,
            isWarmup: set.isWarmup === true,
            isDrop: set.isDrop === true && set.isWarmup !== true,
            isDone: set.isDone !== false && hasWeight,
            // A back-off set keeps its percentage, so it can follow its top set's real weight.
            backoffPercent: backoff > 0 && backoff < 100 ? backoff : null,
            order: startOrder + index,
          };
        });
      const match = existingByName.get(name.trim().toLowerCase());
      if (match) {
        await tx.set.createMany({
          data: setData(match._count.sets).map((set) => ({ ...set, exerciseId: match.id })),
        });
      } else {
        await tx.exercise.create({
          data: {
            name: name.trim(),
            order: nextOrder++,
            supersetGroup: typeof supersetGroup === "string" ? supersetGroup.trim() || null : null,
            workoutId,
            sets: { create: setData(0) },
          },
        });
      }
    }

    return tx.workout.update({
      where: { id: workoutId },
      data: program
        ? {
            programId: parseId(program.id),
            programWeek: parseInt(program.week),
            programDay: parseInt(program.day),
          }
        : {},
      include: WORKOUT_INCLUDE,
    });
  });

  res.json(workout);
});

router.post("/:id/exercises", async (req, res) => {
  const { name } = req.body ?? {};
  if (!name || name.trim() === "") {
    return res.status(400).json({ error: "Exercise name is required" });
  }

  const workoutId = parseId(req.params.id);
  const existingExerciseCount = await prisma.exercise.count({ where: { workoutId } });
  const exercise = await prisma.exercise.create({
    // Trimmed so "Bench " typed by hand is the same exercise as "Bench" from the picker.
    data: { name: name.trim(), order: existingExerciseCount, workoutId },
  });
  res.json(exercise);
});

router.patch("/exercises/:id", async (req, res) => {
  const body = req.body ?? {};
  const data = {};
  if ("supersetGroup" in body) data.supersetGroup = body.supersetGroup?.trim() || null;
  if ("notes" in body) data.notes = body.notes?.trim() || null;
  const exercise = await prisma.exercise.update({ where: { id: parseId(req.params.id) }, data });
  res.json(exercise);
});

router.patch("/:id/exercises/reorder", async (req, res) => {
  const { exerciseIds } = req.body ?? {};
  if (!Array.isArray(exerciseIds)) {
    return res.status(400).json({ error: "exerciseIds must be an array" });
  }
  const workoutId = parseId(req.params.id);
  const ownedCount = await prisma.exercise.count({
    where: { id: { in: exerciseIds }, workoutId },
  });
  if (ownedCount !== exerciseIds.length) {
    return res.status(400).json({ error: "exerciseIds must all belong to this workout" });
  }
  await prisma.$transaction(
    exerciseIds.map((exerciseId, index) =>
      prisma.exercise.update({ where: { id: exerciseId }, data: { order: index } }),
    ),
  );
  res.json({ success: true });
});

router.delete("/exercises/by-name/:name", async (req, res) => {
  const { count } = await prisma.exercise.deleteMany({ where: { name: req.params.name } });
  res.json({ success: true, deletedCount: count });
});

router.delete("/exercises/:id", async (req, res) => {
  await prisma.exercise.delete({ where: { id: parseId(req.params.id) } });
  res.json({ success: true });
});

// A set is done when it is logged, unless the body makes it a plan (`isDone: false`). A body
// saved later (logged offline) brings the moment it was done as `completedAt`.
router.post("/exercises/:id/sets", async (req, res) => {
  const data = parseSet(req.body);
  const isDone = data.isDone ?? true;
  const exerciseId = parseId(req.params.id);
  const existingSetCount = await prisma.set.count({ where: { exerciseId } });
  const set = await prisma.set.create({
    data: {
      ...data,
      isDone,
      completedAt: isDone ? (data.completedAt ?? new Date()) : null,
      order: existingSetCount,
      exercise: { connect: { id: exerciseId } },
    },
  });
  res.json(set);
});

// Several sets for one exercise at once, at its start (warm-ups go before the working sets) or
// at its end. Answers all of the exercise's sets in their new order.
router.post("/exercises/:id/sets/bulk", async (req, res) => {
  const { sets, position = "end" } = req.body ?? {};
  if (!Array.isArray(sets) || sets.length === 0) {
    return res.status(400).json({ error: "sets must be a list of at least one set" });
  }
  if (position !== "start" && position !== "end") {
    return res.status(400).json({ error: 'position must be "start" or "end"' });
  }
  const rows = sets.map((body) => {
    const set = parseSet(body);
    return { ...set, isDone: set.isDone ?? true };
  });
  const exerciseId = parseId(req.params.id);
  const now = new Date();

  const saved = await prisma.$transaction(async (tx) => {
    const existing = await tx.set.findMany({
      where: { exerciseId },
      orderBy: { order: "asc" },
      select: { id: true },
    });
    if (position === "start") {
      // The sets already there move down by as many as come in.
      for (const [index, { id }] of existing.entries()) {
        await tx.set.update({ where: { id }, data: { order: rows.length + index } });
      }
    }
    const startOrder = position === "start" ? 0 : existing.length;
    await tx.set.createMany({
      data: rows.map((set, index) => ({
        ...set,
        completedAt: set.isDone ? (set.completedAt ?? now) : null,
        order: startOrder + index,
        exerciseId,
      })),
    });
    return tx.set.findMany({ where: { exerciseId }, orderBy: { order: "asc" } });
  });
  res.json(saved);
});

router.patch("/exercises/:id/sets/reorder", async (req, res) => {
  const { setIds } = req.body ?? {};
  if (!Array.isArray(setIds)) {
    return res.status(400).json({ error: "setIds must be an array" });
  }
  const exerciseId = parseId(req.params.id);
  const ownedCount = await prisma.set.count({ where: { id: { in: setIds }, exerciseId } });
  if (ownedCount !== setIds.length) {
    return res.status(400).json({ error: "setIds must all belong to this exercise" });
  }
  await prisma.$transaction(
    setIds.map((setId, index) =>
      prisma.set.update({ where: { id: setId }, data: { order: index } }),
    ),
  );
  res.json({ success: true });
});

// Changes only the fields that were sent: { isDone: true } ticks a set off, and the time it was
// done is kept with it (now, or the `completedAt` a change saved later brings).
router.patch("/sets/:id", async (req, res) => {
  const setId = parseId(req.params.id);
  const change = parseSetChange(req.body);
  // A change that could leave a done set without a weight is checked against the set as saved.
  if (change.isDone === true || change.weight === null) {
    const saved = await prisma.set.findUnique({ where: { id: setId } });
    if (!saved) throw new HttpError(404, "Not found");
    refuseDoneWithoutWeight({ ...saved, ...change });
  }
  if ("isDone" in change)
    change.completedAt = change.isDone ? (change.completedAt ?? new Date()) : null;
  const set = await prisma.set.update({ where: { id: setId }, data: change });
  res.json(set);
});

router.delete("/sets/:id", async (req, res) => {
  await prisma.set.delete({ where: { id: parseId(req.params.id) } });
  res.json({ success: true });
});

module.exports = router;
