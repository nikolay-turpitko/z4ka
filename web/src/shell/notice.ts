// A short message at the bottom of the window (Beer's snackbar): shown by the
// class "active" for a few seconds, closed by a touch. Its words are the
// element's own, from the catalog in the markup.
const SHOWN_MS = 4000;

// Gives the function that shows the message; shown again, its time starts anew.
export function notice(el: HTMLElement, ms: number = SHOWN_MS): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hide = (): void => {
    clearTimeout(timer);
    el.classList.remove("active");
  };
  el.addEventListener("click", hide);
  return () => {
    clearTimeout(timer);
    el.classList.add("active");
    timer = setTimeout(hide, ms);
  };
}
