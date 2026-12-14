const express = require("express");
const router = express.Router();
const prisma = require("../prisma/client");
const { parseId } = require("../utils/validate");

const TEMPLATE_INCLUDE = { exercises: { include: { sets: true } } };

router.get("/", async (req, res) => {
  const templates = await prisma.workoutTemplate.findMany({
    include: TEMPLATE_INCLUDE,
    orderBy: { name: "asc" },
  });
  res.json(templates);
});

router.post("/", async (req, res) => {
  const { name, exercises } = req.body ?? {};
  if (!name || !name.trim()) {
    return res.status(400).json({ error: "Name is required" });
  }
  if (!Array.isArray(exercises) || exercises.length === 0) {
    return res.status(400).json({ error: "At least one exercise is required" });
  }
  if (exercises.some((exercise) => !exercise.name?.trim())) {
    return res.status(400).json({ error: "Every exercise needs a name" });
  }

  const template = await prisma.workoutTemplate.create({
    data: {
      name: name.trim(),
      exercises: {
        create: exercises.map((exercise) => ({
          name: exercise.name.trim(),
          sets: {
            create: (exercise.sets || []).map((set) => ({
              weight: set.weight,
              reps: set.reps,
              rpe: set.rpe,
            })),
          },
        })),
      },
    },
    include: TEMPLATE_INCLUDE,
  });
  res.json(template);
});

// `planned: true` makes the template's sets a plan to tick off (a workout of today); otherwise
// they are logged as done (a day filled in afterwards).
router.post("/:id/apply", async (req, res) => {
  const workoutId = parseId(req.body?.workoutId);
  const isDone = req.body?.planned !== true;
  const template = await prisma.workoutTemplate.findUnique({
    where: { id: parseId(req.params.id) },
    include: TEMPLATE_INCLUDE,
  });
  if (!template) {
    return res.status(404).json({ error: "Workout template not found" });
  }

  const existingExerciseCount = await prisma.exercise.count({ where: { workoutId } });
  const createdExercises = [];
  for (const [index, templateExercise] of template.exercises.entries()) {
    const exercise = await prisma.exercise.create({
      data: {
        name: templateExercise.name,
        order: existingExerciseCount + index,
        workoutId,
        sets: {
          create: templateExercise.sets.map((set) => ({
            weight: set.weight,
            reps: set.reps,
            rpe: set.rpe,
            // A set saved from a plan without a weight stays a plan, even on a day gone by.
            isDone: isDone && set.weight !== null,
          })),
        },
      },
      include: { sets: true },
    });
    createdExercises.push(exercise);
  }
  res.json(createdExercises);
});

// Its exercises and sets go with it.
router.delete("/:id", async (req, res) => {
  await prisma.workoutTemplate.delete({ where: { id: parseId(req.params.id) } });
  res.json({ success: true });
});

module.exports = router;
