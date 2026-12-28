import { getHistory, loadSurf } from "./api.js";
import { BEACH_TIME_ZONE } from "./config.js";
import { DateTime, todayAtBeach } from "./dates.js";
import { emptyNode, h } from "./dom.js";
import { formatChance, formatNumber } from "./format.js";
import { nextDay, redFlagOutlook } from "./red-flag.js";

const panel = document.getElementById("outlookPanel");
const list = document.getElementById("outlookDays");

let shown = "";
let shownOn = "";

/** Redraws only when the day, the latest reading or the surf forecast has changed. */
export async function refreshOutlook() {
  const history = getHistory();
  if (!history.length) return;

  const today = todayAtBeach();
  try {
    const surf = await loadSurf();
    const next = [today, history.at(-1).date_time, JSON.stringify(surf.slice(-8))].join();
    if (next === shown) return;
    shown = next;
    shownOn = today;

    const days = redFlagOutlook(history, surf, today);
    list.replaceChildren(...days.map((day) => dayNode(day, today)));
    panel.classList.toggle("hidden", !days.length);
  } catch (error) {
    // It is retried within a minute. Until then the last forecast stays, unless its "Today" is over.
    if (shownOn === today) return;
    shown = "";
    list.replaceChildren(emptyNode("The surf forecast could not be loaded."));
    panel.classList.remove("hidden");
  }
}

function dayNode({ date, feet, chance }, today) {
  return h(
    "li.outlook-day",
    h("span.outlook-date", dayName(date, today)),
    h("strong.outlook-chance", formatChance(chance)),
    h("span.outlook-track", { "aria-hidden": "true" }, h("span.outlook-fill", { style: { width: `${(chance * 100).toFixed(0)}%` } })),
    h("span.outlook-surf", `${formatNumber(feet, 1)} ft surf`)
  );
}

function dayName(date, today) {
  if (date === today) return "Today";
  if (date === nextDay(today)) return "Tomorrow";
  return DateTime.fromISO(date, { zone: BEACH_TIME_ZONE }).toFormat("cccc");
}
