-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Set" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "weight" REAL,
    "reps" INTEGER NOT NULL,
    "rpe" REAL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isWarmup" BOOLEAN NOT NULL DEFAULT false,
    "isDrop" BOOLEAN NOT NULL DEFAULT false,
    "isDone" BOOLEAN NOT NULL DEFAULT true,
    "completedAt" DATETIME,
    "backoffPercent" REAL,
    "exerciseId" INTEGER NOT NULL,
    CONSTRAINT "Set_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "Exercise" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Set" ("backoffPercent", "completedAt", "exerciseId", "id", "isDone", "isDrop", "isWarmup", "order", "reps", "rpe", "weight") SELECT "backoffPercent", "completedAt", "exerciseId", "id", "isDone", "isDrop", "isWarmup", "order", "reps", "rpe", "weight" FROM "Set";
DROP TABLE "Set";
ALTER TABLE "new_Set" RENAME TO "Set";
CREATE INDEX "Set_exerciseId_idx" ON "Set"("exerciseId");
CREATE TABLE "new_Workout" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "date" DATETIME NOT NULL,
    "name" TEXT,
    "notes" TEXT,
    "programId" INTEGER,
    "programWeek" INTEGER,
    "programDay" INTEGER,
    "isPlan" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" DATETIME,
    "finishedAt" DATETIME
);
INSERT INTO "new_Workout" ("date", "finishedAt", "id", "name", "notes", "programDay", "programId", "programWeek", "startedAt") SELECT "date", "finishedAt", "id", "name", "notes", "programDay", "programId", "programWeek", "startedAt" FROM "Workout";
DROP TABLE "Workout";
ALTER TABLE "new_Workout" RENAME TO "Workout";
CREATE INDEX "Workout_date_idx" ON "Workout"("date");
CREATE TABLE "new_WorkoutTemplateSet" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "weight" REAL,
    "reps" INTEGER NOT NULL,
    "rpe" REAL,
    "workoutTemplateExerciseId" INTEGER NOT NULL,
    CONSTRAINT "WorkoutTemplateSet_workoutTemplateExerciseId_fkey" FOREIGN KEY ("workoutTemplateExerciseId") REFERENCES "WorkoutTemplateExercise" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_WorkoutTemplateSet" ("id", "reps", "rpe", "weight", "workoutTemplateExerciseId") SELECT "id", "reps", "rpe", "weight", "workoutTemplateExerciseId" FROM "WorkoutTemplateSet";
DROP TABLE "WorkoutTemplateSet";
ALTER TABLE "new_WorkoutTemplateSet" RENAME TO "WorkoutTemplateSet";
CREATE INDEX "WorkoutTemplateSet_workoutTemplateExerciseId_idx" ON "WorkoutTemplateSet"("workoutTemplateExerciseId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
