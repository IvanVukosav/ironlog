import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import Sheet from "./Sheet";
import Icon from "./Icon";
import StepperField from "./StepperField";
import SwitchRow from "./SwitchRow";
import { formatNumber, toDecimalText, toInputText } from "../utils/numbers";
import styles from "./SetSheet.module.css";

const WEIGHT_STEP_KG = 2.5;
// A weight stepped from an empty field, in a set that has none yet, starts at the empty bar.
const WEIGHT_START_KG = 20;
const REPS_STEP = 1;
const RPE_STEP = 0.5;
const RPE_MIN = 1;
const RPE_MAX = 10;
// An RPE stepped from an empty field starts here.
const RPE_START = 8;
// Steps add up in floating point (0,1 + 0,2), so results are rounded to this many decimals.
const STEP_DECIMALS = 2;

const roundStep = (value) => Number(value.toFixed(STEP_DECIMALS));

// What a field says as a number: NaN for an empty field or anything that is not a number.
function readNumber(text) {
  const decimal = toDecimalText(text);
  return decimal === "" ? NaN : Number(decimal);
}

function draftFromSet(set, language) {
  return {
    weight: toInputText(set.weight, language),
    reps: String(set.reps),
    rpe: toInputText(set.rpe, language),
    isWarmup: Boolean(set.isWarmup),
    isDrop: Boolean(set.isDrop),
  };
}

// The draft as the set it would save, or null while a field holds something a set can't have.
// With `weightOptional` (a plan), an empty weight is no weight: it is chosen on the day.
function readDraft(draft, weightOptional) {
  const weight = weightOptional && draft.weight.trim() === "" ? null : readNumber(draft.weight);
  const reps = readNumber(draft.reps);
  const rpe = draft.rpe.trim() === "" ? null : readNumber(draft.rpe);
  if (!(weight === null || weight >= 0) || !Number.isInteger(reps) || reps < 0) return null;
  if (rpe !== null && !(rpe >= RPE_MIN && rpe <= RPE_MAX)) return null;
  return { weight, reps, rpe, isWarmup: draft.isWarmup, isDrop: draft.isDrop };
}

// The fields of `values` that differ from the saved set.
function changesFrom(values, set) {
  return Object.fromEntries(
    Object.entries(values).filter(([field, value]) => value !== (set[field] ?? null)),
  );
}

/**
 * Everything about one set: its weight, reps and RPE (typed, or stepped with − and +), whether it
 * is a warm-up or a drop set, a copy of it, or deleting it. A change is saved when the sheet
 * closes, by "Done", a tap beside it or Escape; while a field holds something that is not a
 * number, closing drops it. A set not done yet may have no weight.
 *
 * `isCompleting` opens it to tick off a set that has no weight yet: the weight is asked for, and
 * "Done" saves it with the set marked done.
 */
function SetSheet({ set, title, isCompleting = false, onSave, onCopy, onDelete, onClose }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const id = useId();
  const [draft, setDraft] = useState(() => draftFromSet(set, language));
  const values = readDraft(draft, !set.isDone && !isCompleting);
  const changes = values ? changesFrom(values, set) : {};

  const change = (field) => (text) => setDraft((current) => ({ ...current, [field]: text }));
  const stepped = (field, next) =>
    setDraft((current) => ({
      ...current,
      [field]: field === "reps" ? String(next) : toInputText(next, language),
    }));

  const stepWeight = (amount) => {
    const current = readNumber(draft.weight);
    const base = Number.isNaN(current) ? set.weight : current;
    stepped("weight", base === null ? WEIGHT_START_KG : roundStep(Math.max(base + amount, 0)));
  };
  const stepReps = (amount) => {
    const current = readNumber(draft.reps);
    const base = Number.isInteger(current) ? current : set.reps;
    stepped("reps", Math.max(base + amount, 0));
  };
  const stepRpe = (amount) => {
    const current = readNumber(draft.rpe);
    const next = Number.isNaN(current) ? RPE_START : current + amount;
    stepped("rpe", roundStep(Math.min(Math.max(next, RPE_MIN), RPE_MAX)));
  };

  const close = () => {
    if (Object.keys(changes).length > 0) onSave(changes);
    onClose();
  };

  // Only "Done" ticks the set off; closing it any other way keeps just the weight typed.
  const complete = () => {
    onSave({ ...changes, isDone: true });
    onClose();
  };

  const step = (amount) => formatNumber(amount, language);

  return (
    <Sheet labelledBy={`${id}title`} closeLabel={t("log.closeSetOptions")} onClose={close}>
      <div className={styles.header}>
        <h2 id={`${id}title`} className={styles.title}>
          {title}
        </h2>
        <span className={set.isDone ? styles.statusDone : styles.status}>
          {set.isDone ? t("log.setDone") : t("log.setNotDone")}
        </span>
      </div>
      {isCompleting && <p className={styles.hint}>{t("log.weightToComplete")}</p>}

      <div className={styles.fields}>
        <StepperField
          id={`${id}weight`}
          label={t("log.weightLabel")}
          value={draft.weight}
          inputMode="decimal"
          less={{
            label: t("log.lessWeightBy", { step: step(WEIGHT_STEP_KG) }),
            run: () => stepWeight(-WEIGHT_STEP_KG),
          }}
          more={{
            label: t("log.moreWeightBy", { step: step(WEIGHT_STEP_KG) }),
            run: () => stepWeight(WEIGHT_STEP_KG),
          }}
          onChange={change("weight")}
        />
        <StepperField
          id={`${id}reps`}
          label={t("log.repsLabel")}
          value={draft.reps}
          inputMode="numeric"
          less={{ label: t("log.lessReps"), run: () => stepReps(-REPS_STEP) }}
          more={{ label: t("log.moreReps"), run: () => stepReps(REPS_STEP) }}
          onChange={change("reps")}
        />
        <StepperField
          id={`${id}rpe`}
          label={t("log.rpeLabel")}
          value={draft.rpe}
          inputMode="decimal"
          placeholder="—"
          less={{
            label: t("log.lessRpeBy", { step: step(RPE_STEP) }),
            run: () => stepRpe(-RPE_STEP),
          }}
          more={{
            label: t("log.moreRpeBy", { step: step(RPE_STEP) }),
            run: () => stepRpe(RPE_STEP),
          }}
          onChange={change("rpe")}
        />
      </div>

      <div className={styles.divider} aria-hidden="true" />

      {/* A set is a warm-up or a drop set, never both. */}
      <SwitchRow
        label={t("log.warmupLabel")}
        hint={t("log.warmupHint")}
        checked={draft.isWarmup}
        onChange={(isWarmup) =>
          setDraft((current) => ({
            ...current,
            isWarmup,
            isDrop: isWarmup ? false : current.isDrop,
          }))
        }
      />
      <SwitchRow
        label={t("log.dropLabel")}
        hint={t("log.dropHint")}
        checked={draft.isDrop}
        onChange={(isDrop) =>
          setDraft((current) => ({
            ...current,
            isDrop,
            isWarmup: isDrop ? false : current.isWarmup,
          }))
        }
      />

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.secondary}
          onClick={() => {
            if (Object.keys(changes).length > 0) onSave(changes);
            onCopy(values ?? set);
            onClose();
          }}
        >
          <Icon name="copy" />
          {t("log.duplicateSet")}
        </button>
        <button
          type="button"
          className={styles.secondary}
          onClick={() => {
            onDelete();
            onClose();
          }}
        >
          <Icon name="trash" />
          {t("log.deleteSet")}
        </button>
      </div>

      <button
        type="button"
        className={styles.done}
        disabled={!values}
        onClick={isCompleting ? complete : close}
      >
        {t("log.done")}
      </button>
    </Sheet>
  );
}

export default SetSheet;
