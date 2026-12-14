import { useId } from "react";
import { useTranslation } from "react-i18next";
import { daysFromKey, formatWeekdayDate } from "../utils/dates";
import DatePicker from "./DatePicker";
import Sheet from "./Sheet";
import styles from "./DayPickerSheet.module.css";

// Today and the days after it that the list offers; a later day is picked from the calendar.
const DAYS_LISTED = 7;

/**
 * The day for a plan: today and the next six days, a tap each, and any later day from the
 * calendar under them. `today` is today's key; `current` (a day's key, or null) is the day the
 * plan is already on, which the list leaves out. A pick calls `onPick(dayKey)`; while `isBusy`
 * the list waits.
 */
function DayPickerSheet({ title, hint, today, current, isBusy, onPick, onClose }) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [, tomorrow] = daysFromKey(today, 2);
  const days = daysFromKey(today, DAYS_LISTED).filter((day) => day !== current);
  const nearName = { [today]: t("common.today"), [tomorrow]: t("common.tomorrow") };
  // The plan's own day, picked again from the calendar, changes nothing.
  const pick = (day) => (day === current ? onClose() : onPick(day));

  return (
    <Sheet labelledBy={`${id}title`} closeLabel={t("dayPicker.close")} onClose={onClose}>
      <div>
        <h2 id={`${id}title`} className={styles.title}>
          {title}
        </h2>
        <p className={styles.hint}>{hint}</p>
      </div>
      <ul className={styles.list}>
        {days.map((day) => (
          <li key={day}>
            <button
              type="button"
              className={styles.row}
              disabled={isBusy}
              onClick={() => pick(day)}
            >
              <span className={styles.top}>
                <span className={styles.name}>{formatWeekdayDate(day, i18n.language)}</span>
                {nearName[day] && <span className={styles.date}>{nearName[day]}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <DatePicker value={today} min={today} onChange={pick}>
        {t("dayPicker.otherDay")}
      </DatePicker>
    </Sheet>
  );
}

export default DayPickerSheet;
