// Stands in for the app bundle in late-throw.html: it runs, marks the first
// render done a little after load (so the check sees the mark at once, not
// late from a slow load), and throws 150 ms after that, past one macrotask
// and one round trip to the browser.
const html = document.documentElement;
html.dataset["appVersion"] = "page-check";
window.addEventListener("load", () => {
  setTimeout(() => {
    html.toggleAttribute("data-app-ready", true);
    setTimeout(() => {
      throw new Error("thrown 150 ms after ready");
    }, 150);
  }, 100);
});
