import { useTranslation } from "react-i18next";
import Icon from "./Icon";
import styles from "./WorkoutTabs.module.css";

/**
 * A day's workouts, one button each, above the one on screen; the last button starts one more.
 * A workout without a name goes by its place in the day ("Trening 2"), and a finished one has a
 * tick. `currentId` is the workout shown, null while the empty page for one more is.
 */
function WorkoutTabs({ workouts, currentId, onPick, onPickNew }) {
  const { t } = useTranslation();

  return (
    <div className={styles.tabs} role="group" aria-label={t("log.dayWorkouts")}>
      {workouts.map((workout, index) => (
        <button
          key={workout.id}
          type="button"
          className={styles.tab}
          aria-pressed={workout.id === currentId}
          onClick={() => onPick(workout.id)}
        >
          {workout.name || t("log.workoutNumber", { number: index + 1 })}
          {workout.finishedAt && (
            <>
              <Icon name="check" size={16} />
              <span className={styles.srOnly}>{t("log.workoutFinished")}</span>
            </>
          )}
        </button>
      ))}
      <button
        type="button"
        className={styles.tab}
        aria-pressed={currentId === null}
        aria-label={t("log.oneMoreWorkout")}
        title={t("log.oneMoreWorkout")}
        onClick={onPickNew}
      >
        <Icon name="plus" size={18} />
      </button>
    </div>
  );
}

export default WorkoutTabs;
