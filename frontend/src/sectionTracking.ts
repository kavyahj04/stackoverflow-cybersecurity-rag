// Tells the server how long the person spent on each part of the page: the question box, the answer,
// the sources, the "how this answer was made" panel, the search results, the footer.
//
// Parts are marked in the components with data-section="...". The part being read is the last marker
// that has scrolled above a line 40% down the window. Time only counts while the page is in front.
import { sendSectionView } from "./api";

const READING_LINE = 0.4;
const MIN_SECONDS = 1; // scrolling past a part is not reading it
const CHECK_MS = 500;

function sectionOnScreen(): string | null {
  if (document.hidden || !document.hasFocus()) return null;
  const line = window.innerHeight * READING_LINE;
  let current: string | null = null;
  for (const el of document.querySelectorAll<HTMLElement>("[data-section]")) {
    if (el.getBoundingClientRect().top <= line) current = el.dataset.section ?? null;
  }
  return current;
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
