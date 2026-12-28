// h("li.flag-entry", { dataset: { flagType }, onclick }, child, "text") builds an element in one call.
// Classes come from the selector; null and false children are skipped.
export function h(selector, ...args) {
  const [tag, ...classes] = selector.split(".");
  const node = document.createElement(tag);
  if (classes.length) node.className = classes.join(" ");

  args.flat().forEach((arg) => {
    if (arg == null || arg === false) return;
    if (arg instanceof Node || typeof arg !== "object") node.append(arg);
    else setProps(node, arg);
  });

  return node;
}

function setProps(node, props) {
  Object.entries(props).forEach(([key, value]) => {
    if (key === "dataset") Object.assign(node.dataset, value);
    else if (key === "style") Object.entries(value).forEach(([name, v]) => node.style.setProperty(name, v));
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  });
}

/** One of the icons drawn at the top of index.html. */
export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  use.setAttribute("href", `#icon-${name}`);
  svg.append(use);
  return svg;
}

/** An icon and a value. The label is for screen readers and shows on hover. */
export function figure(name, label, value) {
  return h("span.figure", { title: label }, icon(name), h("span.sr-only", `${label}: `), h("strong", value));
}

export const shortLabel = (flag) => (flag.label === "No Flag" ? flag.label : flag.label.replace(" Flag", ""));

export function flagKeyNode(flag, detail, onClick) {
  return h(
    `button.flag-key.${flag.className}`,
    { type: "button", dataset: { flag: flag.className }, "aria-pressed": "false", onclick: onClick },
    h("span.flag-key-swatch"),
    h("span", shortLabel(flag)),
    h("span.flag-key-count", detail)
  );
}

export function emptyNode(message) {
  return h("div.no-data", message);
}

const errorContainer = document.getElementById("errorContainer");

export function showError(message) {
  errorContainer.textContent = message;
  errorContainer.classList.remove("hidden");
}

/** Hides the error, or with `start` only an error that begins with it. */
export function hideError(start = "") {
  if (!errorContainer.textContent.startsWith(start)) return;
  errorContainer.classList.add("hidden");
  errorContainer.textContent = "";
}
