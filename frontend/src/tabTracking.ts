// Tells the server when the person leaves the page, when they come back, and when they close it.
//   "tab":    the page is hidden (another tab, or the browser is minimised)
//   "window": the page is still visible but another window or app has the keyboard
// Closing (or reloading) the tab sends "closed" at once: the page is gone before any wait could end.
import { sendTabEvent } from "./api";

const SETTLE_MS = 200; // switching tabs fires "blur" just before "hidden"; wait to see which it is

/** Start watching. currentRequestId says which result is on screen. Returns a function that stops it. */
export function trackTabSwitches(currentRequestId: () => string | null): () => void {
  let leftAt: number | null = null;       // when they went away; null while they are here
  let reported: "tab" | "window" | null = null; // the "left" event already sent for this absence
  let timer: number | undefined;

  const isAway = () => document.hidden || !document.hasFocus();

  const reportLeft = () => {
    if (leftAt === null || reported) return;
    reported = document.hidden ? "tab" : "window";
    sendTabEvent({ request_id: currentRequestId(), event: "left", how: reported });
  };

  const check = () => {
    if (isAway()) {
      if (leftAt !== null) return;
      leftAt = Date.now();
      timer = window.setTimeout(reportLeft, SETTLE_MS);
    } else if (leftAt !== null) {
      window.clearTimeout(timer);
      // Gone for less than the settle time: a flicker, not a switch. Nothing was sent, nothing to close.
      if (reported) {
        sendTabEvent({
          request_id: currentRequestId(),
          event: "returned",
          how: reported,
          away_seconds: Math.round((Date.now() - leftAt) / 100) / 10,
        });
      }
      leftAt = null;
      reported = null;
    }
  };

  const closed = () => {
    window.clearTimeout(timer);
    sendTabEvent({ request_id: currentRequestId(), event: "closed", how: "tab" });
    // If the browser keeps the page and shows it again (Back button), start fresh
    leftAt = null;
    reported = null;
  };

  document.addEventListener("visibilitychange", check);
  window.addEventListener("blur", check);
  window.addEventListener("focus", check);
  window.addEventListener("pagehide", closed);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", check);
    window.removeEventListener("blur", check);
    window.removeEventListener("focus", check);
    window.removeEventListener("pagehide", closed);
  };
}
