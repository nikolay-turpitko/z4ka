// Stands in for the app bundle in late-chain.html: it runs, marks the first
// render done a little after load, writes a console message every 100 ms for
// 300 ms and throws 150 ms after the last one, 450 ms after ready: each
// message restarts the quiet period.
const html = document.documentElement;
html.dataset["appVersion"] = "page-check";
window.addEventListener("load", () => {
  setTimeout(() => {
    html.toggleAttribute("data-app-ready", true);
    for (const after of [100, 200, 300]) {
      setTimeout(() => console.info(`still busy ${after} ms after ready`), after);
    }
    setTimeout(() => {
      throw new Error("thrown 150 ms after the last console message");
    }, 450);
  }, 100);
});
