import { getHistory, loadSurf } from "./api.js";
import { todayAtBeach } from "./dates.js";
import { redFlagOutlook } from "./red-flag.js";

// The coming days by date, each { date, feet, red, doubleRed }. `failed` says why there are none.
let outlook = { days: new Map(), failed: false };
let from = "";
let madeOn = "";

export const getOutlook = () => outlook;

/** Works the chances out again when the day, the latest reading or the surf forecast changes. Returns whether they did. */
export async function refreshOutlook() {
  const history = getHistory();
  if (!history.length) return false;

  const today = todayAtBeach();
  try {
    const surf = await loadSurf();
    const next = [today, history.at(-1).date_time, JSON.stringify(surf.slice(-8))].join();
    if (next === from) return false;
    from = next;
    madeOn = today;
    outlook = { days: new Map(redFlagOutlook(history, surf, today).map((day) => [day.date, day])), failed: false };
    return true;
  } catch (error) {
    // It is retried within a minute. Until then the last forecast stays, unless it is from another day.
    if (madeOn === today || outlook.failed) return false;
    from = "";
    outlook = { days: new Map(), failed: true };
    return true;
  }
}
