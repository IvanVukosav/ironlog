import { useState, useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { toDateKey } from "../utils/dates";
import styles from "./DatePicker.module.css";

const SUNDAY_INDEX = 0;
const DAYS_PER_WEEK = 7;

// variant "input" looks like a text box and shows dd/mm/yyyy; "text" is plain text that shows
// its children instead (the Log page's date line). With `min` (a day's key), the days before it
// can't be picked.
function DatePicker({ value, onChange, variant = "input", min, children }) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const selectedDate = new Date(value);
  const [viewYear, setViewYear] = useState(selectedDate.getUTCFullYear());
  const [viewMonth, setViewMonth] = useState(selectedDate.getUTCMonth() + 1);
  const containerRef = useRef(null);
  const dropdownRef = useRef(null);

  // Opened near the bottom of a screen or of a sheet, the month would sit out of sight.
  useEffect(() => {
    if (isOpen) dropdownRef.current?.scrollIntoView({ block: "nearest" });
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleClickOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  const openPicker = () => {
    const current = new Date(value);
    setViewYear(current.getUTCFullYear());
    setViewMonth(current.getUTCMonth() + 1);
    setIsOpen(true);
  };

  const prevMonth = () => {
    if (viewMonth === 1) {
      setViewMonth(12);
      setViewYear(viewYear - 1);
    } else {
      setViewMonth(viewMonth - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 12) {
      setViewMonth(1);
      setViewYear(viewYear + 1);
    } else {
      setViewMonth(viewMonth + 1);
    }
  };

  const selectDay = (day) => {
    onChange(toDateKey(viewYear, viewMonth, day));
    setIsOpen(false);
  };

  const firstDayOfWeek = new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay();
  const leadingBlanks = firstDayOfWeek === SUNDAY_INDEX ? DAYS_PER_WEEK - 1 : firstDayOfWeek - 1;
  const daysInMonth = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate();

  const cells = [];
  for (let i = 0; i < leadingBlanks; i++) {
    cells.push(null);
  }
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push(day);
  }

  const isSelected = (day) =>
    day !== null &&
    viewYear === selectedDate.getUTCFullYear() &&
    viewMonth === selectedDate.getUTCMonth() + 1 &&
    day === selectedDate.getUTCDate();
  const isBeforeMin = (day) => min !== undefined && toDateKey(viewYear, viewMonth, day) < min;

  return (
    <div className={styles.container} ref={containerRef}>
      <button
        type="button"
        className={variant === "text" ? styles.triggerText : styles.trigger}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        onClick={() => (isOpen ? setIsOpen(false) : openPicker())}
      >
        {children ?? (
          <>
            {String(selectedDate.getUTCDate()).padStart(2, "0")}/
            {String(selectedDate.getUTCMonth() + 1).padStart(2, "0")}/
            {selectedDate.getUTCFullYear()}
          </>
        )}
      </button>
      {isOpen && (
        <div className={styles.dropdown} ref={dropdownRef}>
          <div className={styles.header}>
            <button type="button" className={styles.navButton} onClick={prevMonth}>
              ‹
            </button>
            <span className={styles.monthLabel}>
              {t("common.months", { returnObjects: true })[viewMonth - 1]} {viewYear}
            </span>
            <button type="button" className={styles.navButton} onClick={nextMonth}>
              ›
            </button>
          </div>
          <div className={styles.weekdayRow}>
            {t("datePicker.weekdays", { returnObjects: true }).map((label) => (
              <span key={label} className={styles.weekdayLabel}>
                {label}
              </span>
            ))}
          </div>
          <div className={styles.dayGrid}>
            {cells.map((day, index) => (
              <button
                type="button"
                key={index}
                className={
                  day === null
                    ? styles.dayCellEmpty
                    : isSelected(day)
                      ? styles.dayCellSelected
                      : styles.dayCell
                }
                disabled={day === null || isBeforeMin(day)}
                onClick={() => day !== null && selectDay(day)}
              >
                {day}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default DatePicker;
