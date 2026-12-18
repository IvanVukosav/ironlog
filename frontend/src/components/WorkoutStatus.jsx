import { useTranslation } from "react-i18next";
import { useNow } from "../hooks/useNow";
import { countSets, elapsedMs, formatClock } from "../utils/activeWorkout";
import Icon from "./Icon";
import styles from "./WorkoutStatus.module.css";

const MAX_PERCENT = 100;

/**
 * The bar that stays at the top while a workout is trained: its clock, with the button that starts,
 * pauses and resumes it, how many sets are done, and "Finish". Nothing else starts the clock, so
 * "Finish" also comes with the first set done. A finished workout shows its length and, on its own
 * day, a way to carry on.
 */
function WorkoutStatus({
  workout,
  isToday,
  onStartClock,
  onPauseClock,
  onResumeClock,
  onFinish,
  onResume,
}) {
  const { t } = useTranslation();
  const isStarted = Boolean(workout.startedAt);
  const isFinished = Boolean(workout.finishedAt);
  const isPaused = Boolean(workout.pausedAt) && !isFinished;
  // Kept going through a pause too, so the clock carries on from the right time after it.
  const now = useNow(isStarted && !isFinished);
  const { done, total, planned } = countSets(workout);
  const showProgress = planned > 0 || Boolean(workout.programId);
  const percent = total > 0 ? (done / total) * MAX_PERCENT : 0;

  const clockLabel = () => {
    if (isFinished) return t("log.finishedLabel");
    return isPaused ? t("log.pausedLabel") : t("log.durationLabel");
  };
  const clockButton = () => {
    if (!isStarted) return { label: t("log.startClock"), icon: "play", run: onStartClock };
    if (isPaused) return { label: t("log.resumeClock"), icon: "play", run: onResumeClock };
    return { label: t("log.pauseClock"), icon: "pause", run: onPauseClock };
  };
  const { label, icon, run } = clockButton();
  const isRunning = isStarted && !isPaused && !isFinished;

  return (
    <div className={styles.sticky}>
      <div className={styles.bar}>
        {!isFinished && (isStarted || isToday) && (
          <button
            type="button"
            className={isRunning ? styles.clockButton : styles.clockButtonStart}
            aria-label={label}
            title={label}
            onClick={run}
          >
            <Icon name={icon} />
          </button>
        )}
        <div className={styles.time}>
          <span className={styles.label}>{clockLabel()}</span>
          <span
            className={
              isRunning || isFinished ? styles.clock : `${styles.clock} ${styles.clockIdle}`
            }
          >
            {/* Finished without the clock ever running: no length to show, as in the summary. */}
            {isFinished && !isStarted ? "—" : formatClock(elapsedMs(workout, now))}
          </span>
        </div>
        <div className={styles.progress}>
          <span className={styles.label}>
            {showProgress
              ? t("log.setsProgress", { done, count: total })
              : t("log.setsDone", { count: done })}
          </span>
          {showProgress && (
            <div
              className={styles.track}
              role="progressbar"
              aria-label={t("log.setsProgress", { done, count: total })}
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={done}
            >
              <div className={styles.fill} style={{ width: `${percent}%` }} />
            </div>
          )}
        </div>
        {!isFinished && (isStarted || done > 0) && (
          <button type="button" className={styles.finishButton} onClick={onFinish}>
            {t("log.finish")}
          </button>
        )}
        {isFinished && isToday && (
          <button type="button" className={styles.resumeButton} onClick={onResume}>
            {t("log.resume")}
          </button>
        )}
      </div>
    </div>
  );
}

export default WorkoutStatus;
