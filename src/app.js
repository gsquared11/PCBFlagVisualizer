import { getHistory } from "./js/api.js";
import { initCalendar, refreshCalendar, renderCalendar, selectDate } from "./js/calendar.js";
import { applyChartDefaults } from "./js/charts.js";
import { refreshCharts } from "./js/charts-tab.js";
import { refreshCurrentFlag } from "./js/current-flag.js";
import { todayAtBeach } from "./js/dates.js";
import { loadDay, showDayFlags } from "./js/day.js";
import { showError } from "./js/dom.js";
import { getOutlook, refreshOutlook } from "./js/outlook.js";
import { initRibbon } from "./js/ribbon.js";
import "./js/raw-table.js";

const menu = document.querySelector(".site-menu");
const tabs = Array.from(document.querySelectorAll("[role='tab']"));
const panels = Array.from(document.querySelectorAll(".tab-content"));
const dayPanel = document.getElementById("dayPanel");
const sideBySide = window.matchMedia("(min-width: 1040px)"); // As in calendar.css

let selectedDate = todayAtBeach();

document.getElementById("year").textContent = new Date().getFullYear();

document.addEventListener("DOMContentLoaded", init);

async function init() {
  applyChartDefaults();
  initCalendar({ onSelect: (date) => showDay(date, true) });
  initRibbon({
    onOpen: (date) => {
      switchTab("calendar");
      showDay(date, true);
    },
  });
  tabs.forEach((tab) => tab.addEventListener("click", () => switchTab(tab.dataset.tab)));
  watchStickyMenu();

  // The reading on screen ages every minute. Phones pause timers in the background, so
  // also check when the page comes back.
  window.setInterval(() => updateFlag(), 60 * 1000);
  document.addEventListener("visibilitychange", () => updateFlag(true));

  try {
    const [flag] = await Promise.allSettled([refreshCurrentFlag(), refreshCalendar()]);
    showDay(selectedDate);
    await updateCalendar(flag.value);
  } catch (error) {
    showError(`Failed to initialize app: ${error.message}`);
  }
}

async function updateFlag(checkNow) {
  if (!document.hidden) await updateCalendar(await refreshCurrentFlag(checkNow));
}

// Loads the history again only for a reading it doesn't have. The browser's copy may be too
// old to have it either.
async function updateCalendar(latest) {
  if (latest && latest.date_time !== getHistory().at(-1)?.date_time) {
    await refreshCalendar({ cache: "no-cache" });
    showDayFlags(selectedDate);
  }
  if (await refreshOutlook()) {
    renderCalendar();
    if (getOutlook().days.has(selectedDate)) showDayFlags(selectedDate);
  }
}

function switchTab(name) {
  tabs.forEach((tab) => {
    const isActive = tab.dataset.tab === name;
    tab.classList.toggle("active", isActive);
    tab.setAttribute("aria-selected", String(isActive));
  });
  panels.forEach((panel) => panel.classList.toggle("active", panel.dataset.tabPanel === name));

  if (name === "charts") refreshCharts();
  if (name === "calendar") renderCalendar();
}

// Highlights the day in the calendar and shows its flags and weather beside it, or below on
// narrow screens, where the page scrolls to them.
function showDay(date, scroll = false) {
  selectedDate = date;
  selectDate(date);
  loadDay(date);
  if (scroll && !sideBySide.matches) dayPanel.scrollIntoView({ behavior: "smooth", block: "start" });
}

function watchStickyMenu() {
  let stickyAt = 0;
  let ticking = false;

  const update = () => menu.classList.toggle("is-stuck", window.scrollY > stickyAt - 8);
  const measure = () => {
    stickyAt = menu.offsetTop;
    update();
  };

  measure();
  window.addEventListener("resize", measure);
  window.addEventListener("scroll", () => {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(() => {
      update();
      ticking = false;
    });
  }, { passive: true });
}
