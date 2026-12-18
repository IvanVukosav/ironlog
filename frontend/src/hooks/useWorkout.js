import { useEffect, useRef, useState } from "react";
import { fetchJson } from "../api";
import { enqueue, hasPending, isConnectionError, newTempId, subscribe } from "../utils/outbox";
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
} from "../utils/offlineWorkout";
import { workoutToOpen } from "../utils/activeWorkout";
import { newChangeKey, sendChange } from "./useOutbox";
import { useReportError } from "./useReportError";
import {
  withExerciseChanged,
  withExercisesAdded,
  withExercisesInOrder,
  withLists,
  withSetAdded,
  withSetChanged,
  withSetsInOrder,
  withWorkoutChanged,
  withoutExercise,
  withoutSet,
} from "../utils/workoutState";

// Picked in place of a workout: the day's empty page, from which one more workout starts.
export const NEW_WORKOUT = "new";

const exerciseIn = (workout, exerciseId) =>
  workout.exercises.find((exercise) => exercise.id === exerciseId);
const setIn = (workout, setId) =>
  workout.exercises.flatMap((exercise) => exercise.sets).find((set) => set.id === setId);
const now = () => new Date().toISOString();

/**
 * A change to one of the day's workouts as a change to the day: `offline` and `change` get that
 * workout, and a workout `change` answers with null (deleted, moved away) leaves the day. The
 * workout is found by its id, so an answer that comes back after another workout was opened
 * still lands on its own.
 */
const forWorkout = (workoutId, spec) => ({
  ...spec,
  offline: spec.offline && ((day) => spec.offline(day.find((workout) => workout.id === workoutId))),
  change: (day, answer) =>
    day
      .map((workout) => (workout.id === workoutId ? spec.change(workout, answer) : workout))
      .filter(Boolean),
});

/**
 * The workouts of one day (`date` is a "2026-11-04" key), oldest first, the one of them on
 * screen, and every change to it.
 *
 * `workout` is the one picked with `pickWorkout`, or else the one `workoutToOpen` names; null
 * while the day has none, or when NEW_WORKOUT is picked. `isLoading` is true until the day's
 * answer is in. Switching the date starts loading again, so one day's workout is never shown, or
 * changed, under another day's date.
 *
 * Each action saves the change and then shows it. It resolves to what the server answered, or
 * to null once a failure has been reported, so a caller only has to look at what it got back.
 *
 * Without a connection, a change is shown at once and waits in the outbox (utils/outbox.js) until
 * it can be sent; the action resolves to the answer worked out here (utils/offlineWorkout.js). While
 * any change waits, new ones queue behind it, so the server gets them in the order they were made.
 * The day is kept on the phone too, so it opens without a connection. Only applying a workout
 * template and moving a workout to another day need the server.
 */
export function useWorkout(date) {
  const reportError = useReportError();
  const [loaded, setLoaded] = useState({ date: null, workouts: [] });
  const isLoading = loaded.date !== date;
  const workouts = isLoading ? [] : loaded.workouts;
  // The workout picked on a day; leaving the day leaves the pick behind.
  const [picked, setPicked] = useState({ date: null, id: null });
  const pickedId = picked.date === date ? picked.id : null;
  const workout =
    pickedId === NEW_WORKOUT
      ? null
      : (workouts.find((candidate) => candidate.id === pickedId) ?? workoutToOpen(workouts));
  // The day as it is right now, also between a change and the next render: a change made without
  // a connection works its answer out from it.
  const latest = useRef(loaded);

  useEffect(() => {
    latest.current = loaded;
    if (loaded.date !== null) keepWorkouts(loaded.date, loaded.workouts);
  }, [loaded]);

  useEffect(() => {
    // A slow answer for a day already left behind must not replace the day on screen.
    let isStale = false;
    const load = () =>
      fetchJson(`/api/workouts?date=${date}`).then(
        (saved) => {
          if (isStale) return;
          // Changes still waiting aren't on the server yet; the copy kept here has them.
          const kept = hasPending(date) ? keptWorkouts(date) : undefined;
          setLoaded({ date, workouts: kept ?? saved.map(withLists) });
        },
        (err) => {
          if (isStale) return;
          const kept = isConnectionError(err) ? keptWorkouts(date) : undefined;
          if (kept !== undefined) setLoaded({ date, workouts: kept });
          else reportError(err);
        },
      );
    load();
    // Once every waiting change is saved, the server's copy has their real ids: load it again.
    const unsubscribe = subscribe(({ pending, previous }) => {
      if (pending === 0 && previous > 0) load();
    });
    return () => {
      isStale = true;
      unsubscribe();
    };
  }, [date, reportError]);

  // A change that comes back after the date was switched finds another day loaded and is dropped.
  const show = (change) =>
    setLoaded((current) =>
      current.date === date ? { date, workouts: change(current.workouts) } : current,
    );

  const fail = (err) => {
    reportError(err);
    return null;
  };

  // The change waits in the outbox; its answer, worked out here, shows at once.
  const queue = (spec, key) => {
    const base = latest.current.date === date ? latest.current.workouts : [];
    let worked;
    try {
      worked = spec.offline(base);
    } catch (err) {
      return Promise.resolve(fail(err));
    }
    const { answer, creates } = worked;
    latest.current = { date, workouts: spec.change(base, answer) };
    show((current) => spec.change(current, answer));
    enqueue({
      date,
      method: spec.method,
      path: spec.path,
      json: spec.later ? spec.later(spec.json) : spec.json,
      key,
      creates,
    });
    return Promise.resolve(answer);
  };

  /**
   * Sends a change, { method, path, json, change, offline, later }, and shows `change(workouts,
   * answer)` once it is saved. `offline(workouts)` works out { answer, creates } for a change that
   * may wait in the outbox, and `later(json)` is the body it is sent with then (with the moment it
   * happened, which the server would otherwise take as the moment it hears of it).
   */
  const run = (spec) => {
    const key = newChangeKey();
    if (spec.offline && hasPending()) return queue(spec, key);
    return sendChange({ method: spec.method, path: spec.path, json: spec.json, key }).then(
      (answer) => {
        show((current) => spec.change(current, answer));
        return answer;
      },
      (err) => (spec.offline && isConnectionError(err) ? queue(spec, key) : fail(err)),
    );
  };

  // A change to the workout on screen.
  const runOnWorkout = (spec) => run(forWorkout(workout.id, spec));

  // Dragging shows the new order at once; saving only makes it last.
  const runOrder = (spec, change) => {
    show(forWorkout(workout.id, { change }).change);
    return runOnWorkout({ ...spec, change: (current) => current, offline: () => ({ answer: {} }) });
  };

  const deleted = () => ({ answer: { success: true } });

  // The workout `id` is opened on `day` (by default the one shown) once that day is.
  const pickWorkout = (id, day = date) => setPicked({ date: day, id });

  return {
    workouts,
    workout,
    isLoading,
    isPickingNew: pickedId === NEW_WORKOUT,
    pickWorkout,

    // One more workout on the day, opened at once. `isPlan` makes it a plan ("Složi trening"),
    // whose sets wait to be ticked off.
    createWorkout: async (isPlan = false) => {
      const created = await run({
        method: "POST",
        path: "/api/workouts",
        json: { date, isPlan },
        offline: () => {
          const id = newTempId();
          return { answer: localWorkout(date, id, isPlan), creates: { kind: "row", id } };
        },
        change: (current, answer) => [...current, withLists(answer)],
      });
      if (created) pickWorkout(created.id);
      return created;
    },
    // The workout, not started yet, moved to the day `to`, where it is opened: it leaves this
    // one. Needs the server.
    moveWorkout: async (to) => {
      const moved = await runOnWorkout({
        method: "POST",
        path: `/api/workouts/${workout.id}/move`,
        json: { date: to },
        change: () => null,
      });
      if (moved) pickWorkout(moved.id, to);
      return moved;
    },
    // `fields` is { name }, { notes }, or the clock's: startedAt, pausedAt, pausedMs, finishedAt.
    updateWorkout: (fields) =>
      runOnWorkout({
        method: "PATCH",
        path: `/api/workouts/${workout.id}`,
        json: fields,
        offline: (current) => ({ answer: localWorkoutChange(current, fields) }),
        change: withWorkoutChanged,
      }),
    // Ends the workout now, or at `finishedAt` (an ISO time); the sets never done are deleted.
    finishWorkout: (finishedAt) => {
      const at = finishedAt ?? now();
      return runOnWorkout({
        method: "POST",
        path: `/api/workouts/${workout.id}/finish`,
        json: finishedAt ? { finishedAt } : {},
        later: () => ({ finishedAt: at }),
        offline: (current) => ({ answer: localFinish(current, at) }),
        change: (current, finished) => withLists(finished),
      });
    },
    // The workout on screen, or the day's workout `id`.
    deleteWorkout: (id = workout.id) =>
      run(
        forWorkout(id, {
          method: "DELETE",
          path: `/api/workouts/${id}`,
          offline: deleted,
          change: () => null,
        }),
      ),

    addExercise: (name) =>
      runOnWorkout({
        method: "POST",
        path: `/api/workouts/${workout.id}/exercises`,
        json: { name },
        offline: (current) => {
          const id = newTempId();
          return { answer: localExercise(current, name, id), creates: { kind: "row", id } };
        },
        change: (current, exercise) => withExercisesAdded(current, [exercise]),
      }),
    // `planned` makes the template's sets a plan to tick off instead of done sets.
    applyTemplate: (templateId, planned) =>
      runOnWorkout({
        method: "POST",
        path: `/api/workout-templates/${templateId}/apply`,
        json: { workoutId: workout.id, planned },
        change: withExercisesAdded,
      }),
    // `program` is { id, week, day }, or null for sets from elsewhere (a past workout done again);
    // the answer is the whole workout with the sets in it.
    loadProgramDay: (program, exercises) =>
      runOnWorkout({
        method: "POST",
        path: `/api/workouts/${workout.id}/exercises/bulk`,
        json: { program, exercises },
        offline: (current) => localProgramDay(current, program, exercises, newTempId),
        change: (current, updated) => withLists(updated),
      }),
    reorderExercises: (exercises) =>
      runOrder(
        {
          method: "PATCH",
          path: `/api/workouts/${workout.id}/exercises/reorder`,
          json: { exerciseIds: exercises.map((exercise) => exercise.id) },
        },
        (current) => withExercisesInOrder(current, exercises),
      ),
    // `fields` is { supersetGroup } or { notes }.
    updateExercise: (exerciseId, fields) =>
      runOnWorkout({
        method: "PATCH",
        path: `/api/workouts/exercises/${exerciseId}`,
        json: fields,
        offline: (current) => ({
          answer: localExerciseChange(exerciseIn(current, exerciseId), fields),
        }),
        change: withExerciseChanged,
      }),
    deleteExercise: (exerciseId) =>
      runOnWorkout({
        method: "DELETE",
        path: `/api/workouts/exercises/${exerciseId}`,
        offline: deleted,
        change: (current) => withoutExercise(current, exerciseId),
      }),

    // `values` is { weight, reps, rpe, isWarmup }, as typed or as numbers, and `isDone: false`
    // for a set that is only planned.
    addSet: (exerciseId, values) => {
      const at = now();
      return runOnWorkout({
        method: "POST",
        path: `/api/workouts/exercises/${exerciseId}/sets`,
        json: values,
        later: (json) => withCompletedAt(json, at),
        offline: (current) => {
          const id = newTempId();
          const set = localSet(exerciseIn(current, exerciseId), values, id, at);
          return { answer: set, creates: { kind: "row", id } };
        },
        change: withSetAdded,
      });
    },
    // Several sets at the start ("start") or the end ("end") of the exercise.
    addSets: (exerciseId, sets, position) => {
      const at = now();
      const place = position ?? "end";
      return runOnWorkout({
        method: "POST",
        path: `/api/workouts/exercises/${exerciseId}/sets/bulk`,
        json: { sets, position },
        later: (json) => ({ ...json, sets: json.sets.map((set) => withCompletedAt(set, at)) }),
        offline: (current) => {
          const ids = sets.map(() => newTempId());
          const all = localSets(exerciseIn(current, exerciseId), sets, place, ids, at);
          return { answer: all, creates: { kind: "sets", ids, position: place } };
        },
        change: (current, savedSets) => withSetsInOrder(current, exerciseId, savedSets),
      });
    },
    // `values` holds only what changes: { isDone: true } ticks a set off.
    updateSet: (setId, values) => {
      const at = now();
      return runOnWorkout({
        method: "PATCH",
        path: `/api/workouts/sets/${setId}`,
        json: values,
        later: (json) => (json.isDone === true ? { ...json, completedAt: at } : json),
        offline: (current) => ({ answer: localSetChange(setIn(current, setId), values, at) }),
        change: withSetChanged,
      });
    },
    deleteSet: (setId) =>
      runOnWorkout({
        method: "DELETE",
        path: `/api/workouts/sets/${setId}`,
        offline: deleted,
        change: (current) => withoutSet(current, setId),
      }),
    reorderSets: (exerciseId, sets) =>
      runOrder(
        {
          method: "PATCH",
          path: `/api/workouts/exercises/${exerciseId}/sets/reorder`,
          json: { setIds: sets.map((set) => set.id) },
        },
        (current) => withSetsInOrder(current, exerciseId, sets),
      ),
  };
}
