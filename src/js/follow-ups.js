import { flagFollowUps, flagRuns } from "./analytics.js";
import { emptyNode, h, icon, shortLabel } from "./dom.js";
import { formatDuration } from "./format.js";

const list = document.getElementById("followUps");

/** For each flag, how long it usually flies and the share of each flag that replaced it. */
export function renderFollowUps(history) {
  const groups = flagFollowUps(flagRuns(history)).filter((group) => group.completed > 0);
  if (!groups.length) {
    list.replaceChildren(h("li", emptyNode("Not enough flag changes are on record yet.")));
    return;
  }

  const longest = Math.max(...groups.map((group) => group.medianHours));
  list.replaceChildren(...groups.map(({ flag, medianHours, completed, next }) => {
    const share = (item) => `${shortLabel(item.flag)} ${Math.round(item.share * 100)}%`;
    return h(
      `li.follow-up.${flag.className}`,
      h("span.sr-only", flag.label),
      h("span.follow-up-track", { title: `${shortLabel(flag)}, median of ${completed}` },
        h("span.follow-up-fill", { style: { width: `${((medianHours / longest) * 100).toFixed(1)}%` } }),
        h("span.follow-up-time", formatDuration(medianHours))),
      icon("next"),
      h("span.sr-only", `then ${next.map(share).join(", ")}`),
      h("span.follow-up-next", { "aria-hidden": "true" }, next.map((item) =>
        h(`span.flag-chip.${item.flag.className}`, { title: share(item), style: { "flex-grow": item.count } })))
    );
  }));
}
