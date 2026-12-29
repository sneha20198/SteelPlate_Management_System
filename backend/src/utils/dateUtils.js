import { WORKING_DAYS } from "../config/constants.js";

// Uses the local calendar date. toISOString() would give the UTC date,
// which is the previous day in India before 05:30.
export function formatDate(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function parseDate(value) {
  return new Date(`${value}T00:00:00`);
}

export function getDayName(date) {
  return date.toLocaleDateString("en-US", { weekday: "long" });
}

export function isWorkingDay(date) {
  return WORKING_DAYS.includes(date.getDay());
}

export function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function rangeOfWorkingDates(startDate, endDate) {
  const dates = [];
  let cursor = new Date(startDate);

  while (cursor <= endDate) {
    if (isWorkingDay(cursor)) {
      dates.push(formatDate(cursor));
    }
    cursor = addDays(cursor, 1);
  }

  return dates;
}
