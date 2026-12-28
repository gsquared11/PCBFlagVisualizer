import { BEACH_TIME_ZONE, DATA_START_DATE } from "./config.js";
import { getHistory, loadHistory } from "./api.js";
import { groupFlagsByDate } from "./analytics.js";
import { DateTime, formatDate, todayAtBeach } from "./dates.js";
import { emptyNode, h, hideError, icon, showError } from "./dom.js";
import { flagStretches, mostSevereFlag } from "./flags.js";
import { formatChance } from "./format.js";
import { getOutlook } from "./outlook.js";
import { isDoubleRed, isRed } from "./red-flag.js";

const grid = document.getElementById("calendar-grid");
const title = document.getElementById("calendarTitle");
const dateInput = document.getElementById("flagDate");
const prevButton = document.getElementById("prevMonthBtn");
const nextButton = document.getElementById("nextMonthBtn");
const outlookNote = document.getElementById("outlookNote");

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

  // The date field is see-through, over its button. Phones open their own picker.
  dateInput.addEventListener("click", () => {
    try {
      dateInput.showPicker();
    } catch (error) {
      dateInput.focus();
    }
  });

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
    renderCalendar();
    showError(`${failed}: ${error.message}`);
  }
}

/** Marks the day and shows its month. */
export function selectDate(date) {
  state.selectedDate = date;
  dateInput.value = date;
  // Forecast days are shown with the current month, even past its end.
  const today = todayAtBeach();
  const month = beachDate(date > today ? today : date).startOf("month");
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
  const history = getHistory();
  const flagsByDate = groupFlagsByDate(history);
  const today = todayAtBeach();
  const focused = grid.contains(document.activeElement) && document.activeElement.dataset.date;

  title.textContent = month.toFormat("LLLL yyyy");
  prevButton.disabled = month <= beachDate(DATA_START_DATE).startOf("month");
  nextButton.disabled = month >= beachDate(today).startOf("month");

  // Blank days would say that no flags were recorded.
  if (!history.length) {
    grid.replaceChildren(emptyNode("No flags loaded."));
    return;
  }

  // The current month runs on until the forecast ends.
  const { days: outlook, failed } = getOutlook();
  const isCurrent = month.hasSame(beachDate(today), "month");
  const lastForecast = [...outlook.keys()].at(-1) ?? today;
  dateInput.max = lastForecast;
  const monthEnd = month.endOf("month").startOf("day");
  const last = isCurrent ? DateTime.max(monthEnd, beachDate(lastForecast)) : monthEnd;

  const days = [];
  for (let date = month; date <= last; date = date.plus({ days: 1 })) {
    const iso = date.toISODate();
    days.push(dayNode(date, flagsByDate.get(iso) || [], outlook.get(iso), iso < DATA_START_DATE || (iso > today && !outlook.has(iso))));
  }
  grid.replaceChildren(
    ...["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => h("div.calendar-day-header", day)),
    ...Array.from({ length: month.weekday % 7 }, () => h("div.calendar-day.empty")),
    ...days
  );
  if (focused) grid.querySelector(`[data-date="${focused}"]`)?.focus({ preventScroll: true });

  outlookNote.classList.toggle("hidden", !isCurrent || (!outlook.size && !failed));
  outlookNote.replaceChildren(...(outlook.size
    ? [...chanceKey(Boolean(grid.querySelector(".is-double"))), "Follow the flags posted at the beach."]
    : ["The surf forecast could not be loaded."]));
}

function moveMonth(delta) {
  state.month = state.month.plus({ months: delta });
  renderCalendar();

  // Restart the slide so repeated clicks in one direction animate each time.
  grid.classList.remove("slide-next", "slide-prev");
  void grid.offsetWidth;
  grid.classList.add(delta > 0 ? "slide-next" : "slide-prev");
}

const chanceKey = (withDouble) => (withDouble
  ? ["Estimated chance of ", icon("flag"), " red or double red, ", h("span.double-key", icon("flags")), " double red. "]
  : [icon("flag"), " Estimated chance of a red flag. "]);

function dayNode(date, readings, forecast, disabled) {
  const stretches = flagStretches(readings);
  const highest = readings.length ? mostSevereFlag(readings) : null;
  // Once a flag has flown, the day's color says so. A slim chance of double red is only read out.
  const red = forecast && !(highest && isRed(highest)) ? forecast.red : null;
  const doubleRed = forecast && !(highest && isDoubleRed(highest)) ? forecast.doubleRed : null;
  const words = [
    stretches.map(({ flag }) => flag.label).join(", then ") || (red === null && "no flags recorded"),
    red !== null && `estimated chance of a red flag ${formatChance(red)}`,
    doubleRed !== null && `estimated chance of double red ${formatChance(doubleRed)}`,
  ];

  const button = h(
    "button.calendar-day",
    {
      type: "button",
      disabled,
      dataset: { date: date.toISODate() },
      "aria-label": `${formatDate(date.toISODate())}: ${words.filter(Boolean).join(", ")}`,
      onclick: () => state.onSelect(date.toISODate()),
    },
    h("span.calendar-day-number", date.hasSame(state.month, "month") || date.day > 1 ? date.day : date.toFormat("LLL d")),
    (red !== null || doubleRed >= 0.05) && h("span.calendar-day-chances",
      red !== null && h("span.calendar-day-chance", icon("flag"), formatChance(red)),
      doubleRed >= 0.05 && h("span.calendar-day-chance.is-double", icon("flags"), formatChance(doubleRed))),
    // A day whose flag changed shows each flag in order, as wide as the time it flew.
    stretches.length > 1 && h("span.calendar-day-changes", stretches.map(({ flag, readings: count }) =>
      h(`span.flag-chip.${flag.className}`, { style: { "flex-grow": count } })))
  );

  markSelected(button);
  if (highest) {
    button.classList.add("has-flags", highest.className);
  } else if (red !== null) {
    button.classList.add("is-forecast");
    button.style.setProperty("--chance", `${Math.round(red * 100)}%`);
  }
  return button;
}
