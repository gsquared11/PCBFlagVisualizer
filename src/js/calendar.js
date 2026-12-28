import { BEACH_TIME_ZONE, DATA_START_DATE } from "./config.js";
import { getHistory, loadHistory } from "./api.js";
import { groupFlagsByDate } from "./analytics.js";
import { DateTime, formatDate, todayAtBeach } from "./dates.js";
import { h, hideError, shortLabel, showError } from "./dom.js";
import { flagStretches, mostSevereFlag } from "./flags.js";

const grid = document.getElementById("calendar-grid");
const title = document.getElementById("calendarTitle");
const dateInput = document.getElementById("flagDate");
const prevButton = document.getElementById("prevMonthBtn");
const nextButton = document.getElementById("nextMonthBtn");

// Opens on the current month at the beach, whatever the visitor's own time zone.
const state = {
  month: beachDate(todayAtBeach()).startOf("month"),
  selectedDate: null,
  onSelect: () => {},
};

function beachDate(date) {
  return DateTime.fromISO(date, { zone: BEACH_TIME_ZONE });
}

export function initCalendar({ onSelect }) {
  state.onSelect = onSelect;
  prevButton.addEventListener("click", () => moveMonth(-1));
  nextButton.addEventListener("click", () => moveMonth(1));

  // Typing a year passes through dates outside the record; wait for one inside it.
  dateInput.min = DATA_START_DATE;
  dateInput.max = todayAtBeach();
  dateInput.addEventListener("change", () => {
    if (dateInput.value && dateInput.checkValidity()) state.onSelect(dateInput.value);
  });
}

export async function refreshCalendar(options) {
  const failed = "Failed to load calendar flags";
  try {
    await loadHistory(options);
    renderCalendar();
    hideError(failed);
  } catch (error) {
    showError(`${failed}: ${error.message}`);
  }
}

/** Marks the day and shows its month. */
export function selectDate(date) {
  state.selectedDate = date;
  dateInput.value = date;
  const month = beachDate(date).startOf("month");
  if (!month.equals(state.month)) {
    state.month = month;
    renderCalendar();
    return;
  }
  // Redrawing would drop keyboard focus from the day just chosen.
  grid.querySelectorAll(".calendar-day[data-date]").forEach((day) => markSelected(day));
}

function markSelected(day) {
  const selected = day.dataset.date === state.selectedDate;
  day.classList.toggle("selected", selected);
  day.setAttribute("aria-pressed", String(selected));
}

export function renderCalendar() {
  const { month } = state;
  const flagsByDate = groupFlagsByDate(getHistory());
  const today = todayAtBeach();

  title.textContent = month.toFormat("LLLL yyyy");
  dateInput.max = today;
  prevButton.disabled = month <= beachDate(DATA_START_DATE).startOf("month");
  nextButton.disabled = month >= beachDate(today).startOf("month");

  grid.replaceChildren(
    ...["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => h("div.calendar-day-header", day)),
    ...Array.from({ length: month.weekday % 7 }, () => h("div.calendar-day.empty")),
    ...Array.from({ length: month.daysInMonth }, (_, index) => {
      const date = month.set({ day: index + 1 }).toISODate();
      return dayNode(date, index + 1, flagsByDate.get(date) || [], date < DATA_START_DATE || date > today);
    })
  );
}

function moveMonth(delta) {
  state.month = state.month.plus({ months: delta });
  renderCalendar();

  // Restart the slide so repeated clicks in one direction animate each time.
  grid.classList.remove("slide-next", "slide-prev");
  void grid.offsetWidth;
  grid.classList.add(delta > 0 ? "slide-next" : "slide-prev");
}

function dayNode(date, day, readings, disabled) {
  const stretches = flagStretches(readings);
  const highest = readings.length ? mostSevereFlag(readings) : null;
  const button = h(
    "button.calendar-day",
    {
      type: "button",
      disabled,
      dataset: { date },
      "aria-label": `${formatDate(date)}: ${stretches.map(({ flag }) => flag.label).join(", then ") || "no flags recorded"}`,
      onclick: () => state.onSelect(date),
    },
    h("span.calendar-day-number", day),
    // A day whose flag changed shows each flag in order.
    stretches.length > 1 && h("span.calendar-day-changes", stretches.map(({ flag }) => h(`span.flag-chip.${flag.className}`))),
    highest && h("span.calendar-day-meta", shortLabel(highest))
  );

  markSelected(button);
  if (highest) button.classList.add("has-flags", highest.className);
  return button;
}
