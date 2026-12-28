import { API } from "./config.js";
import { withBeachTime } from "./dates.js";

export async function apiGet(url, params = {}, options = {}) {
  const endpoint = new URL(url, window.location.origin);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      endpoint.searchParams.set(key, value);
    }
  });

  const response = await fetch(endpoint.pathname + endpoint.search, options);
  if (!response.ok) {
    const { error } = await response.json().catch(() => ({}));
    throw new Error(error || `HTTP ${response.status}`);
  }

  return response.json();
}

// Every flag reading since the data start, with its beach time worked out
// once. The calendar and the charts share one copy.
let history = [];

export const getHistory = () => history;

export async function loadHistory(options) {
  history = withBeachTime(await apiGet(API.flagHistory, {}, options));
  return history;
}

const SURF_MAX_AGE = 60 * 60 * 1000;
let surf = null;
let surfAt = 0;

/** Daily surf since the data start and for the days ahead. The forecast and the charts share one copy for an hour. */
export function loadSurf() {
  if (!surf || Date.now() - surfAt > SURF_MAX_AGE) {
    surfAt = Date.now();
    const request = apiGet(API.surf).then(({ days }) => days);
    request.catch(() => { if (surf === request) surf = null; });
    surf = request;
  }
  return surf;
}
