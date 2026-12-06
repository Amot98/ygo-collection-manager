/**
 * What a web page has and a desktop window should not: reloading
 * (F5, Ctrl+R) and the WebView's context menu, except in text fields where it offers cut, copy
 * and paste. Production builds only: development keeps them for debugging.
 */
export function lockWebViewChrome() {
  window.addEventListener("keydown", (event) => {
    const reload =
      event.key === "F5" || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "r");
    if (reload) event.preventDefault();
  });
  window.addEventListener("contextmenu", (event) => {
    const target = event.target as HTMLElement | null;
    const editable = target?.closest("input, textarea, [contenteditable='true']");
    if (!editable) event.preventDefault();
  });
}
