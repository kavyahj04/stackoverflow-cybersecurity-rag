// Tells the server how long the person spent on each part of the page: the question box, the answer,
// the sources, the "how this answer was made" panel, the search results, the footer.
//
// Parts are marked in the components with data-section="...". A part runs from its marker down to the
// next marker. The part being read is the one filling the most of the window. The question box is the
// exception: once a quarter of the window shows a result, the result counts, so an answer that appears
// under the box is "answer" even before any scrolling (typing in the box is recorded as its own action).
// Time only counts while the page is in front.
import { sendSectionView } from "./api";

const RESULT_SHARE = 0.25; // this much of the window showing a result outweighs the question box
const MIN_SECONDS = 1; // scrolling past a part is not reading it
const CHECK_MS = 500;

function sectionOnScreen(): string | null {
  if (document.hidden || !document.hasFocus()) return null;
  const marks = Array.from(document.querySelectorAll<HTMLElement>("[data-section]"));
  const tops = marks.map((el) => el.getBoundingClientRect().top);
  const pageBottom = document.documentElement.getBoundingClientRect().bottom;
  let best: string | null = null;          // fills the most of the window
  let bestResult: string | null = null;    // the same, leaving out the question box
  let most = 0;
  let mostResult = 0;
  marks.forEach((el, i) => {
    const name = el.dataset.section ?? null;
    const bottom = i + 1 < marks.length ? tops[i + 1] : pageBottom;
    const onScreen = Math.min(bottom, window.innerHeight) - Math.max(tops[i], 0); // pixels of it in the window
    if (onScreen > most) [most, best] = [onScreen, name];
    if (name !== "ask" && onScreen > mostResult) [mostResult, bestResult] = [onScreen, name];
  });
  return mostResult >= window.innerHeight * RESULT_SHARE ? bestResult : best;
}

/** Start watching. currentRequestId says which result is on screen. Returns a function that stops it. */
export function trackSections(currentRequestId: () => string | null): () => void {
  let section: string | null = null;
  let requestId: string | null = null;
  let since = 0;

  const finish = () => {
    if (section === null) return;
    const seconds = Math.round((Date.now() - since) / 100) / 10;
    if (seconds >= MIN_SECONDS) sendSectionView({ request_id: requestId, section, seconds });
    section = null;
  };

  const check = () => {
    const now = sectionOnScreen();
    const id = currentRequestId();
    if (now === section && id === requestId) return;
    finish(); // a different part, a new result, or the page went to the background
    section = now;
    requestId = id;
    since = Date.now();
  };

  const timer = window.setInterval(check, CHECK_MS);
  // Background tabs run timers late, so close the current part the moment the page is left
  document.addEventListener("visibilitychange", check);
  window.addEventListener("blur", check);
  window.addEventListener("focus", check);
  window.addEventListener("pagehide", finish);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", check);
    window.removeEventListener("blur", check);
    window.removeEventListener("focus", check);
    window.removeEventListener("pagehide", finish);
  };
}
