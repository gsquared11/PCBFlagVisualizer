import { API } from "./config.js";
import { withBeachTime } from "./dates.js";

export async function apiGet(url, params = {}) {
  const endpoint = new URL(url, window.location.origin);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      endpoint.searchParams.set(key, value);
    }
  });

  const response = await fetch(endpoint.pathname + endpoint.search);
  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(payload.error || `HTTP ${response.status}`);
  }

  return payload;
}

// Every flag reading since the data start, with its beach time worked out
// once. The calendar and the charts share one copy.
let history = [];

export const getHistory = () => history;

export async function loadHistory() {
  history = withBeachTime(await apiGet(API.flagHistory));
  return history;
}
