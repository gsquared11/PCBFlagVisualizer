// The rule every deployed page, script and stylesheet meets, here and in the
// portfolio: no comments, and no indented markup in a page (<pre> keeps its
// spacing).
export function isMinified(name, text) {
  return name.endsWith('.html')
    ? !/<!--|^[ \t]+</m.test(text.replace(/<pre\b[\s\S]*?<\/pre>/gi, ''))
    : !/^[ \t]*(\/\/|\/\*)/m.test(text);
}
