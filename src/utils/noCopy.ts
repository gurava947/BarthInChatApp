/** Where a person writes; there everything works as on every other page. */
const writing = "input, textarea, [contenteditable='true'], [contenteditable='']";

/**
 * INChat is an app, not a page: a press on its words, icons, logo, photos and videos does what INChat gives it to do and
 * nothing else. The browser's own menu (copy, download, open in Chrome), its selection and its dragging stay away. The
 * copy buttons and the Copy of a message are INChat's own and go on working: they write to the clipboard themselves.
 */
export function keepWhole(doc: Document) {
  for (const name of ["contextmenu", "selectstart", "dragstart", "copy", "cut"]) doc.addEventListener(name, (event) => {
    // A selection starts in the words themselves, which stand in an element.
    const at = event.target as Partial<Element> & { parentElement?: Element | null } | null;
    const place = at?.closest ? at as Element : at?.parentElement;
    if (!place?.closest(writing)) event.preventDefault();
  });
}
