import { useState, useEffect, useEffectEvent, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import ExerciseCard from "../components/ExerciseCard";
import DatePicker from "../components/DatePicker";
import DayPickerSheet from "../components/DayPickerSheet";
import Icon from "../components/Icon";
import ProgramLoader from "../components/ProgramLoader";
import RepeatWorkoutSheet from "../components/RepeatWorkoutSheet";
import WorkoutStatus from "../components/WorkoutStatus";
import WorkoutSummary from "../components/WorkoutSummary";
import WorkoutTabs from "../components/WorkoutTabs";
import { fetchJson } from "../api";
import { useRestTimer } from "../context/useRestTimer";
import { useToast } from "../context/useToast";
import { useSettings } from "../context/useSettings";
import { useDateParam } from "../hooks/useDateParam";
import { useDragReorder } from "../hooks/useDragReorder";
import { usePendingChanges } from "../hooks/useOutbox";
import { useReportError } from "../hooks/useReportError";
import { useTrainedWorkouts } from "../hooks/useTrainedWorkouts";
import { NEW_WORKOUT, useWorkout } from "../hooks/useWorkout";
import {
  canMove,
  countSets,
  DEFAULT_REST_SECONDS,
  findNextSet,
  isEmptyWorkout,
  isPlanning,
  lastActivity,
  resumedClock,
  shouldAutoClose,
  STOPPED_CLOCK,
  workoutToOpen,
} from "../utils/activeWorkout";
import { DEFAULT_E1RM_FORMULA } from "../utils/oneRepMax";
import { formatWeekdayDate, todayKey } from "../utils/dates";
import { MUSCLE_GROUPS, muscleGroupLabel } from "../utils/muscleGroups";
import { cameFromMenu } from "../utils/navigation";
import { formatWeight } from "../utils/numbers";
import { repeatedExercises } from "../utils/repeatWorkout";
import { withSetChanged } from "../utils/workoutState";
import styles from "./Log.module.css";

// The filter that shows every group; a value, shown as "Sve"/"All".
const ALL_MUSCLE_GROUPS_FILTER = "Sve";
const SUPERSET_COLORS = ["#3ba7ff", "#3ec95c", "#ffb020", "#c678dd", "#ff6b9d"];

function Log() {
  const { t, i18n } = useTranslation();
  const { showError, showSuccess } = useToast();
  const reportError = useReportError();
  // Changes made without a connection, still on their way to the server.
  const pendingChanges = usePendingChanges();
  const [date, setDate] = useDateParam();
  const { workouts, workout, isLoading, isPickingNew, pickWorkout, ...actions } = useWorkout(date);
  const [exerciseName, setExerciseName] = useState("");
  const [exerciseTemplates, setExerciseTemplates] = useState([]);
  const [showExercisePicker, setShowExercisePicker] = useState(false);
  const [savePromptName, setSavePromptName] = useState(null);
  const [savePromptMuscleGroup, setSavePromptMuscleGroup] = useState("");
  const [muscleGroupFilter, setMuscleGroupFilter] = useState(ALL_MUSCLE_GROUPS_FILTER);
  const { settings } = useSettings();
  const [workoutTemplates, setWorkoutTemplates] = useState([]);
  const [showTemplatePicker, setShowTemplatePicker] = useState(false);
  const [saveTemplateName, setSaveTemplateName] = useState(null);
  const [programs, setPrograms] = useState([]);
  const [showProgramLoader, setShowProgramLoader] = useState(false);
  // "Ponovi trening": the past workouts it offers (not this one), whether their list is open, and
  // whether the one picked is being loaded.
  const trained = useTrainedWorkouts();
  const repeatable = trained.workouts.filter((past) => past.id !== workout?.id);
  const [showRepeat, setShowRepeat] = useState(false);
  const [isRepeating, setIsRepeating] = useState(false);
  const [showWorkoutMenu, setShowWorkoutMenu] = useState(false);
  // "Prebaci na drugi dan": whether its list of days is open, and whether the move is under way.
  const [showMove, setShowMove] = useState(false);
  const [isMoving, setIsMoving] = useState(false);
  // The workout whose notes box was opened from the menu; a workout with notes always shows it.
  const [notesOpenFor, setNotesOpenFor] = useState(null);
  const exercisePickerRef = useRef(null);
  const templatePickerRef = useRef(null);
  const workoutMenuRef = useRef(null);
  const pickerMode = settings?.exercisePickerMode ?? "chips";
  const showWorkoutNotes = Boolean(workout?.notes) || notesOpenFor === workout?.id;
  const restTimer = useRestTimer();
  const [showSummary, setShowSummary] = useState(false);
  // The workout that closed itself, so a second answer arriving meanwhile does not send it again.
  const autoClosedFor = useRef(null);

  const today = todayKey();
  const isToday = date === today;
  // From today on, sets that come in already filled in (a program day, a template, a copy) are a
  // plan to tick off; on a day filled in afterwards they are done at once.
  const isLiveDay = date >= today;
  const planning = isPlanning(workout, date, today);
  const restSeconds = settings?.restSeconds ?? DEFAULT_REST_SECONDS;
  const formula = settings?.e1rmFormula ?? DEFAULT_E1RM_FORMULA;
  const next = workout ? findNextSet(workout) : null;
  const setCounts = workout ? countSets(workout) : null;

  const exerciseDrag = useDragReorder(workout?.exercises || [], actions.reorderExercises);

  // "Čučanj 140 kg × 5", for the rest timer's "next".
  const describeSet = ({ exercise, set }) =>
    `${exercise.name} ${t("log.setWeightReps", {
      weight: formatWeight(set.weight, i18n.language),
      reps: set.reps,
    })}`;

  // A set just became done. On its own day it starts the rest, named after the set that follows it,
  // except before a drop set, which comes straight after: the rest waits for the last drop. The
  // workout's clock is left alone: only its own button starts it.
  const onSetDone = (saved) => {
    if (!isToday || !workout || workout.finishedAt) return;
    const following = findNextSet(withSetChanged(workout, saved));
    if (following?.set.isDrop && following.exercise.id === saved.exerciseId) {
      restTimer.skip();
      return;
    }
    restTimer.start(restSeconds, following ? describeSet(following) : null);
  };

  // A workout left started for hours closes itself at its last done set, as "Finish" would. With
  // nothing done there is nothing to close, and finishing would delete its plan: only the clock
  // goes back.
  const autoClose = useEffectEvent((current) => {
    autoClosedFor.current = current.id;
    if (countSets(current).done === 0) {
      actions.updateWorkout(STOPPED_CLOCK);
      return;
    }
    actions.finishWorkout(new Date(lastActivity(current)).toISOString());
  });
  useEffect(() => {
    if (workout && autoClosedFor.current !== workout.id && shouldAutoClose(workout, Date.now())) {
      autoClose(workout);
    }
  }, [workout]);

  // Trening picked in the menu starts the day afresh: a workout nothing was put into goes, and
  // the day opens as it would (on the start page, when nothing is left). Once per pick.
  const location = useLocation();
  const menuPickDone = useRef(null);
  const clearEmptyWorkouts = useEffectEvent(() => {
    pickWorkout(null);
    workouts.filter(isEmptyWorkout).forEach((empty) => actions.deleteWorkout(empty.id));
  });
  useEffect(() => {
    if (isLoading || !cameFromMenu(location) || menuPickDone.current === location.key) return;
    menuPickDone.current = location.key;
    clearEmptyWorkouts();
  }, [isLoading, location]);

  const startClock = () => actions.updateWorkout({ startedAt: new Date().toISOString() });
  const pauseClock = () => actions.updateWorkout({ pausedAt: new Date().toISOString() });
  const resumeClock = () => actions.updateWorkout(resumedClock(workout, Date.now()));

  const finishWorkout = async () => {
    if (!(await actions.finishWorkout())) return;
    restTimer.skip();
    setShowSummary(false);
  };

  useEffect(() => {
    fetchJson("/api/exercise-templates").then(setExerciseTemplates).catch(reportError);
    fetchJson("/api/workout-templates").then(setWorkoutTemplates).catch(reportError);
    fetchJson("/api/programs").then(setPrograms).catch(reportError);
  }, [reportError]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (exercisePickerRef.current && !exercisePickerRef.current.contains(event.target)) {
        setShowExercisePicker(false);
      }
      if (templatePickerRef.current && !templatePickerRef.current.contains(event.target)) {
        setShowTemplatePicker(false);
      }
      if (workoutMenuRef.current && !workoutMenuRef.current.contains(event.target)) {
        setShowWorkoutMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Each menu item closes the menu, then does its thing.
  const fromWorkoutMenu = (run) => () => {
    setShowWorkoutMenu(false);
    run();
  };

  const deleteWorkout = () => {
    if (window.confirm(t("log.confirmDeleteWorkout"))) actions.deleteWorkout();
  };

  // The plan goes to the day picked, beside any workout already there, and Trening follows it.
  const moveWorkout = async (day) => {
    setIsMoving(true);
    const moved = await actions.moveWorkout(day);
    setIsMoving(false);
    if (!moved) return;
    setShowMove(false);
    showSuccess(t("log.movedTo", { day: formatWeekdayDate(day, i18n.language) }));
    setDate(day);
  };

  const addExercise = async () => {
    const name = exerciseName.trim();
    if (!name) return;

    const isSameName = (other) => other.name.toLowerCase() === name.toLowerCase();
    if (workout.exercises.some(isSameName)) {
      showError(t("log.exerciseAlreadyAdded", { name }));
      // Left open, the list would lie over the cards and take the next click meant for them.
      setShowExercisePicker(false);
      return;
    }

    if (!(await actions.addExercise(name))) return;
    setExerciseName("");
    setShowExercisePicker(false);
    // Only an exercise that made it into the workout is worth offering for the list.
    if (!exerciseTemplates.some(isSameName)) setSavePromptName(name);
  };

  // Saved when the box is left, and only if it says something new.
  const updateWorkoutName = (name) => {
    if (name.trim() !== (workout.name || "")) actions.updateWorkout({ name });
  };

  const updateWorkoutNotes = (notes) => {
    if (notes.trim() !== (workout.notes || "")) actions.updateWorkout({ notes });
  };

  const saveExerciseTemplate = (name, muscleGroup) => {
    if (!muscleGroup) return;
    fetchJson("/api/exercise-templates", {
      method: "POST",
      json: { name, muscleGroup },
    })
      .then((data) => {
        setExerciseTemplates((prev) =>
          [...prev, data].sort((templateA, templateB) =>
            templateA.name.localeCompare(templateB.name),
          ),
        );
        setSavePromptName(null);
        setSavePromptMuscleGroup("");
      })
      .catch(reportError);
  };

  const saveWorkoutTemplate = () => {
    if (!saveTemplateName || !saveTemplateName.trim() || !workout) return;
    fetchJson("/api/workout-templates", {
      method: "POST",
      json: {
        name: saveTemplateName.trim(),
        exercises: workout.exercises.map((exercise) => ({
          name: exercise.name,
          sets: exercise.sets.map((set) => ({
            weight: set.weight,
            reps: set.reps,
            rpe: set.rpe,
          })),
        })),
      },
    })
      .then((data) => {
        setWorkoutTemplates((prev) =>
          [...prev, data].sort((templateA, templateB) =>
            templateA.name.localeCompare(templateB.name),
          ),
        );
        setSaveTemplateName(null);
      })
      .catch(reportError);
  };

  const applyWorkoutTemplate = async (templateId) => {
    if (await actions.applyTemplate(templateId, isLiveDay)) setShowTemplatePicker(false);
  };

  const loadProgramDay = async (program, exercises) => {
    const asLoaded = exercises.map((exercise) => ({
      ...exercise,
      sets: exercise.sets.map((set) => ({ ...set, isDone: !isLiveDay })),
    }));
    if (!(await actions.loadProgramDay(program, asLoaded))) return;
    setShowProgramLoader(false);
    // A workout without a name takes the program day's.
    const dayName = programs
      .find((candidate) => candidate.id === program.id)
      ?.days.find((day) => day.dayNumber === program.day)?.name;
    if (!workout.name && dayName) actions.updateWorkout({ name: dayName });
  };

  // A past workout's exercises and sets added to this one: a plan from today on, done sets on a
  // day filled in afterwards. A workout without a name takes the past one's.
  const repeatHere = async (past) => {
    setIsRepeating(true);
    const loaded = await actions.loadProgramDay(null, repeatedExercises(past, !isLiveDay));
    setIsRepeating(false);
    if (!loaded) return;
    setShowRepeat(false);
    if (!workout.name && past.name) actions.updateWorkout({ name: past.name });
  };

  // The workout on screen (a past day's) done again today, as a plan: added to today's workout
  // not finished yet, or made into one more with this one's name. Then today opens on it.
  const repeatToday = async () => {
    const exercises = repeatedExercises(workout, false);
    try {
      const open = workoutToOpen(await fetchJson(`/api/workouts?date=${today}`));
      const existing = open && !open.finishedAt ? open : null;
      const target =
        existing ??
        (await fetchJson("/api/workouts", {
          method: "POST",
          json: { date: today, name: workout.name },
        }));
      await fetchJson(`/api/workouts/${target.id}/exercises/bulk`, {
        method: "POST",
        json: { exercises },
      });
      if (existing && !existing.name && workout.name) {
        await fetchJson(`/api/workouts/${existing.id}`, {
          method: "PATCH",
          json: { name: workout.name },
        });
      }
      pickWorkout(target.id, today);
      setDate(today);
    } catch (err) {
      reportError(err);
    }
  };

  const deleteWorkoutTemplate = (templateId) => {
    fetchJson(`/api/workout-templates/${templateId}`, { method: "DELETE" })
      .then(() =>
        setWorkoutTemplates((prev) => prev.filter((template) => template.id !== templateId)),
      )
      .catch(reportError);
  };

  const removeExerciseTemplate = (id) => {
    fetchJson(`/api/exercise-templates/${id}`, { method: "DELETE" })
      .then(() => setExerciseTemplates((prev) => prev.filter((template) => template.id !== id)))
      .catch(reportError);
  };

  const filteredTemplates = exerciseTemplates.filter((template) => {
    const matchesSearch =
      !exerciseName.trim() ||
      template.name.toLowerCase().includes(exerciseName.trim().toLowerCase());
    const matchesGroup =
      muscleGroupFilter === ALL_MUSCLE_GROUPS_FILTER || template.muscleGroup === muscleGroupFilter;
    return matchesSearch && matchesGroup;
  });

  const workoutProgram = workout?.programId
    ? programs.find((program) => program.id === workout.programId)
    : null;

  const supersetGroups = [
    ...new Set(
      (workout?.exercises || []).map((exercise) => exercise.supersetGroup).filter(Boolean),
    ),
  ];
  const supersetColorByGroup = Object.fromEntries(
    supersetGroups.map((group, index) => [group, SUPERSET_COLORS[index % SUPERSET_COLORS.length]]),
  );

  return (
    <div className={styles.page}>
      {/* The bar above names the page; the heading is for screen readers. */}
      <h1 className={styles.srOnly}>{t("log.title")}</h1>

      <header className={styles.header}>
        <div className={styles.headerText}>
          <DatePicker value={date} onChange={setDate} variant="text">
            {formatWeekdayDate(date, i18n.language)}
            <Icon name="chevronDown" size={16} />
          </DatePicker>
          {workout && (
            // Uncontrolled: the key is what makes it show the next day's workout, or a name given
            // from elsewhere (a program day's, when one is loaded).
            <input
              key={`${workout.id}:${workout.name ?? ""}`}
              type="text"
              className={styles.workoutName}
              aria-label={t("log.workoutNameLabel")}
              placeholder={t("log.untitledWorkout")}
              defaultValue={workout.name || ""}
              onBlur={(event) => updateWorkoutName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.target.blur();
              }}
            />
          )}
          {workoutProgram && (
            <span className={styles.programTag}>
              {t("log.programTag", {
                name: workoutProgram.name,
                week: workout.programWeek,
                day: workout.programDay,
              })}
            </span>
          )}
        </div>
        {workout && (
          <div className={styles.menuWrapper} ref={workoutMenuRef}>
            <button
              type="button"
              className={styles.menuButton}
              aria-label={t("log.workoutOptions")}
              aria-expanded={showWorkoutMenu}
              onClick={() => setShowWorkoutMenu((prev) => !prev)}
            >
              <Icon name="more" />
            </button>
            {showWorkoutMenu && (
              <div className={styles.menuDropdown}>
                {!showWorkoutNotes && (
                  <button
                    type="button"
                    className={styles.menuItem}
                    onClick={fromWorkoutMenu(() => setNotesOpenFor(workout.id))}
                  >
                    {t("log.addNote")}
                  </button>
                )}
                {workout.exercises.length > 0 && (
                  <button
                    type="button"
                    className={styles.menuItem}
                    onClick={fromWorkoutMenu(() => setSaveTemplateName(""))}
                  >
                    {t("log.saveAsTemplate")}
                  </button>
                )}
                {/* With two or more, the + beside them does it. */}
                {workouts.length === 1 && (
                  <button
                    type="button"
                    className={styles.menuItem}
                    onClick={fromWorkoutMenu(() => pickWorkout(NEW_WORKOUT))}
                  >
                    {t("log.oneMoreWorkout")}
                  </button>
                )}
                {/* Moving needs the server, so not while changes wait to be sent. */}
                {canMove(workout) && pendingChanges === 0 && (
                  <button
                    type="button"
                    className={styles.menuItem}
                    onClick={fromWorkoutMenu(() => setShowMove(true))}
                  >
                    {t("log.moveWorkout")}
                  </button>
                )}
                {date < today && repeatedExercises(workout, false).length > 0 && (
                  <button
                    type="button"
                    className={styles.menuItem}
                    onClick={fromWorkoutMenu(repeatToday)}
                  >
                    {t("repeat.repeatToday")}
                  </button>
                )}
                <button
                  type="button"
                  className={styles.menuItem}
                  onClick={fromWorkoutMenu(deleteWorkout)}
                >
                  {t("log.deleteWorkout")}
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      {pendingChanges > 0 && (
        <p className={styles.offlineNote} role="status">
          <Icon name="cloudOff" size={16} />
          <span>{t("offline.waiting", { count: pendingChanges })}</span>
        </p>
      )}

      {(workouts.length > 1 || isPickingNew) && (
        <WorkoutTabs
          workouts={workouts}
          currentId={workout?.id ?? null}
          onPick={pickWorkout}
          onPickNew={() => pickWorkout(NEW_WORKOUT)}
        />
      )}

      {workout && showWorkoutNotes && (
        <textarea
          key={workout.id}
          className={styles.workoutNotesInput}
          aria-label={t("log.workoutNotesPlaceholder")}
          placeholder={t("log.workoutNotesPlaceholder")}
          rows={2}
          autoFocus={!workout.notes}
          defaultValue={workout.notes || ""}
          onBlur={(event) => updateWorkoutNotes(event.target.value)}
        />
      )}

      {saveTemplateName !== null && (
        <div className={styles.savePrompt}>
          <span className={styles.savePromptText}>{t("log.templateNameLabel")}</span>
          <input
            type="text"
            className={styles.savePromptSelect}
            autoFocus
            value={saveTemplateName}
            onChange={(event) => setSaveTemplateName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") saveWorkoutTemplate();
              if (event.key === "Escape") setSaveTemplateName(null);
            }}
          />
          <button
            className={styles.savePromptYes}
            disabled={!saveTemplateName.trim()}
            onClick={saveWorkoutTemplate}
          >
            {t("common.save")}
          </button>
          <button className={styles.savePromptNo} onClick={() => setSaveTemplateName(null)}>
            {t("common.no")}
          </button>
        </div>
      )}

      {/* Not offered until the day has answered: it may turn out to have a workout already. */}
      {/* A day to come can only get a plan; today can get either; a day gone by a workout. */}
      {!workout && !isLoading && (
        <div className={styles.emptyState}>
          <p className={styles.emptyText}>
            {isPickingNew ? t("log.oneMoreWorkoutHint") : t("log.noWorkout")}
          </p>
          <div className={styles.emptyActions}>
            {date <= today && (
              <button
                type="button"
                className={styles.startButton}
                onClick={() => actions.createWorkout()}
              >
                {t("log.startWorkout")}
              </button>
            )}
            {isLiveDay && (
              <button
                type="button"
                className={isToday ? styles.startButtonSecondary : styles.startButton}
                onClick={() => actions.createWorkout(true)}
              >
                {t("plan.button")}
              </button>
            )}
          </div>
        </div>
      )}

      {workout && workout.exercises.length > 0 && (isToday || workout.startedAt) && (
        <WorkoutStatus
          workout={workout}
          isToday={isToday}
          onStartClock={startClock}
          onPauseClock={pauseClock}
          onResumeClock={resumeClock}
          onFinish={() => setShowSummary(true)}
          onResume={() =>
            actions.updateWorkout({ finishedAt: null, ...resumedClock(workout, Date.now()) })
          }
        />
      )}

      {planning && <p className={styles.hint}>{t("plan.hint")}</p>}
      {!planning &&
        workout &&
        isToday &&
        !workout.startedAt &&
        setCounts.total > 0 &&
        setCounts.done === 0 && <p className={styles.hint}>{t("log.planHint")}</p>}

      {workout && (
        <div>
          <div className={styles.cardList}>
            {workout.exercises.map((exercise) => (
              <ExerciseCard
                key={exercise.id}
                exercise={exercise}
                actions={actions}
                showE1rm={settings?.showE1rm ?? true}
                e1rmFormula={formula}
                supersetColor={
                  exercise.supersetGroup ? supersetColorByGroup[exercise.supersetGroup] : null
                }
                isDragging={exerciseDrag.isDragging(exercise.id)}
                dropPosition={exerciseDrag.dropPosition(exercise.id)}
                dragItemProps={exerciseDrag.getItemProps(exercise.id)}
                dragHandleProps={exerciseDrag.getHandleProps(exercise.id)}
                nextSetId={next?.set.id ?? null}
                isLiveDay={isLiveDay}
                isPlanning={planning}
                onSetDone={onSetDone}
              />
            ))}
          </div>

          {/* Under the cards once there are any: a workout in progress shows its sets first. */}
          <div className={workout.exercises.length > 0 ? styles.addSectionBelow : undefined}>
            <div className={styles.addRow}>
              <div className={styles.addExercise} ref={exercisePickerRef}>
                <input
                  type="text"
                  className={styles.exerciseInput}
                  aria-label={t("log.searchOrTypeExercise")}
                  placeholder={t("log.searchOrTypeExercise")}
                  value={exerciseName}
                  onChange={(event) => {
                    setExerciseName(event.target.value);
                    setShowExercisePicker(true);
                    setSavePromptName(null);
                  }}
                  onFocus={() => setShowExercisePicker(true)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setShowExercisePicker(false);
                  }}
                />
                <button type="button" className={styles.addButton} onClick={addExercise}>
                  {t("log.addExercise")}
                </button>
                {showExercisePicker && (
                  <div className={styles.exercisePicker}>
                    {pickerMode === "chips" && (
                      <div className={styles.muscleGroupChips}>
                        {[ALL_MUSCLE_GROUPS_FILTER, ...MUSCLE_GROUPS].map((group) => (
                          <button
                            key={group}
                            className={
                              muscleGroupFilter === group
                                ? styles.muscleGroupChipActive
                                : styles.muscleGroupChip
                            }
                            onClick={() => setMuscleGroupFilter(group)}
                          >
                            {group === ALL_MUSCLE_GROUPS_FILTER
                              ? t("muscleGroups.all")
                              : muscleGroupLabel(group, t)}
                          </button>
                        ))}
                      </div>
                    )}

                    {pickerMode === "twoStep" &&
                      !exerciseName.trim() &&
                      muscleGroupFilter === ALL_MUSCLE_GROUPS_FILTER && (
                        <div className={styles.categoryList}>
                          {MUSCLE_GROUPS.map((group) => (
                            <button
                              key={group}
                              className={styles.categoryListItem}
                              onClick={() => setMuscleGroupFilter(group)}
                            >
                              {muscleGroupLabel(group, t)}
                            </button>
                          ))}
                        </div>
                      )}

                    {pickerMode === "twoStep" &&
                      !exerciseName.trim() &&
                      muscleGroupFilter !== ALL_MUSCLE_GROUPS_FILTER && (
                        <button
                          className={styles.backButton}
                          onClick={() => setMuscleGroupFilter(ALL_MUSCLE_GROUPS_FILTER)}
                        >
                          {t("log.back")}
                        </button>
                      )}

                    {(pickerMode === "chips" ||
                      exerciseName.trim() ||
                      muscleGroupFilter !== ALL_MUSCLE_GROUPS_FILTER) && (
                      <>
                        {filteredTemplates.map((template) => (
                          <div key={template.id} className={styles.exercisePickerItem}>
                            <button
                              className={styles.exercisePickerName}
                              onClick={() => {
                                setExerciseName(template.name);
                                setShowExercisePicker(false);
                              }}
                            >
                              {template.name}
                              {template.muscleGroup && (
                                <span className={styles.exercisePickerGroup}>
                                  {muscleGroupLabel(template.muscleGroup, t)}
                                </span>
                              )}
                            </button>
                            <button
                              className={styles.exercisePickerRemove}
                              onClick={() => removeExerciseTemplate(template.id)}
                            >
                              ✕
                            </button>
                          </div>
                        ))}
                        {exerciseName.trim() &&
                          !exerciseTemplates.some(
                            (template) =>
                              template.name.toLowerCase() === exerciseName.trim().toLowerCase(),
                          ) && (
                            <button
                              type="button"
                              className={styles.exercisePickerCustom}
                              onClick={addExercise}
                            >
                              {t("log.addAsExercise", { name: exerciseName.trim() })}
                            </button>
                          )}
                      </>
                    )}
                  </div>
                )}
              </div>
              {(workoutTemplates.length > 0 || programs.length > 0 || repeatable.length > 0) && (
                <div className={styles.loaders}>
                  {workoutTemplates.length > 0 && (
                    <div className={styles.templatePicker} ref={templatePickerRef}>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        aria-expanded={showTemplatePicker}
                        onClick={() => setShowTemplatePicker((prev) => !prev)}
                      >
                        {t("log.loadTemplate")}
                      </button>
                      {showTemplatePicker && (
                        <div className={styles.exercisePicker}>
                          {workoutTemplates.map((template) => (
                            <div key={template.id} className={styles.exercisePickerItem}>
                              <button
                                className={styles.exercisePickerName}
                                onClick={() => applyWorkoutTemplate(template.id)}
                              >
                                {template.name}
                                <span className={styles.exercisePickerGroup}>
                                  {template.exercises.length} {t("log.exercisesSuffix")}
                                </span>
                              </button>
                              <button
                                className={styles.exercisePickerRemove}
                                aria-label={t("common.delete")}
                                onClick={() => deleteWorkoutTemplate(template.id)}
                              >
                                ✕
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {programs.length > 0 && (
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      aria-expanded={showProgramLoader}
                      onClick={() => setShowProgramLoader((prev) => !prev)}
                    >
                      {t("log.loadProgram")}
                    </button>
                  )}
                  {repeatable.length > 0 && (
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      aria-haspopup="dialog"
                      onClick={() => setShowRepeat(true)}
                    >
                      {t("repeat.button")}
                    </button>
                  )}
                </div>
              )}
            </div>
            {savePromptName && (
              <div className={styles.savePrompt}>
                <span className={styles.savePromptText}>
                  {t("log.savePromptExercise", { name: savePromptName })}
                </span>
                <select
                  className={styles.savePromptSelect}
                  value={savePromptMuscleGroup}
                  onChange={(event) => setSavePromptMuscleGroup(event.target.value)}
                >
                  <option value="">{t("log.muscleGroupPlaceholder")}</option>
                  {MUSCLE_GROUPS.map((group) => (
                    <option key={group} value={group}>
                      {muscleGroupLabel(group, t)}
                    </option>
                  ))}
                </select>
                <button
                  className={styles.savePromptYes}
                  disabled={!savePromptMuscleGroup}
                  onClick={() => saveExerciseTemplate(savePromptName, savePromptMuscleGroup)}
                >
                  {t("common.save")}
                </button>
                <button
                  className={styles.savePromptNo}
                  onClick={() => {
                    setSavePromptName(null);
                    setSavePromptMuscleGroup("");
                  }}
                >
                  {t("common.no")}
                </button>
              </div>
            )}

            {showProgramLoader && (
              <ProgramLoader
                programs={programs}
                formula={formula}
                onLoad={loadProgramDay}
                onClose={() => setShowProgramLoader(false)}
              />
            )}
            {showRepeat && (
              <RepeatWorkoutSheet
                workouts={repeatable}
                hasMore={trained.hasMore}
                isLoadingMore={trained.isLoadingMore}
                isPlan={isLiveDay}
                isBusy={isRepeating}
                onPick={repeatHere}
                onLoadMore={trained.loadMore}
                onClose={() => setShowRepeat(false)}
              />
            )}
          </div>
        </div>
      )}

      {showMove && workout && (
        <DayPickerSheet
          title={t("log.moveWorkout")}
          hint={t("log.moveHint")}
          today={today}
          current={date}
          isBusy={isMoving}
          onPick={moveWorkout}
          onClose={() => setShowMove(false)}
        />
      )}

      {showSummary && workout && (
        <WorkoutSummary
          workout={workout}
          formula={formula}
          onDone={finishWorkout}
          onContinue={() => setShowSummary(false)}
        />
      )}
    </div>
  );
}

export default Log;
