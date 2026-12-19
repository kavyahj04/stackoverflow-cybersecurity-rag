// Tells the server what the person does on the page, one row per action:
//   page_open      the page was opened (window size and browser)
//   click          a button or link was clicked (its label, or where the link goes)
//   copy / cut     text was copied (how much, and the first words)
//   paste          text was pasted (how much, and the first words)
//   typed          a burst of typing in the question box ended (keys pressed, deletions, seconds)
//   right_click    the right-click menu was opened
//   shortcut       a browser shortcut was pressed: developer tools, view source, find, print, save
//   window_resize  the window changed size (docking the developer tools does this)
//   print          the page was printed
// Everything is caught at the document, so new buttons and links are covered without extra code.
//
// What a page cannot see: what happens in other tabs or apps, and anything inside the developer tools.
import { sendAction, type Action } from "./api";

const SNIPPET = 100;       // characters of copied or pasted text that are kept
const TYPING_PAUSE_MS = 2000;
const RESIZE_PAUSE_MS = 500;

const short = (text: string, max = SNIPPET) => text.replace(/\s+/g, " ").trim().slice(0, max);

/** The name of a browser shortcut worth recording, or null for ordinary typing. */
function shortcutName(e: KeyboardEvent): string | null {
  const key = e.key.toLowerCase();
  const main = e.ctrlKey || e.metaKey; // Ctrl on Windows/Linux, Cmd on a Mac
  if (key === "f12") return "developer tools (F12)";
  if (main && (e.shiftKey || e.altKey) && ["i", "j", "c"].includes(key)) return `developer tools (${key.toUpperCase()})`;
  if (main && key === "u") return "view source";
  if (main && !e.shiftKey && !e.altKey) {
    if (key === "f") return "find in page";
    if (key === "p") return "print";
    if (key === "s") return "save page";
  }
  return null;
}

function windowSize(): string {
  // A large gap between outer and inner size usually means a docked panel such as the developer tools
  return `page ${window.innerWidth}x${window.innerHeight}, window ${window.outerWidth}x${window.outerHeight}`;
}

/** Start watching. currentRequestId says which result is on screen. Returns a function that stops it. */
export function trackActions(currentRequestId: () => string | null): () => void {
  const send = (action: Action["action"], detail?: string) =>
    sendAction({ request_id: currentRequestId(), action, detail });

  const onClick = (e: MouseEvent) => {
    const el = (e.target as Element | null)?.closest?.("a, button, summary");
    if (!el) return;
    if (el instanceof HTMLAnchorElement) send("click", `link: ${el.getAttribute("href") ?? ""} (${short(el.textContent ?? "", 60)})`);
    else send("click", `${el.tagName.toLowerCase()}: ${short(el.textContent ?? "")}`);
  };

  const onCopy = (e: ClipboardEvent) => {
    const text = document.getSelection()?.toString() ?? "";
    send(e.type === "cut" ? "cut" : "copy", `${text.length} chars: ${short(text)}`);
  };

  const onPaste = (e: ClipboardEvent) => {
    const text = e.clipboardData?.getData("text") ?? "";
    send("paste", `${text.length} chars: ${short(text)}`);
  };

  const onContextMenu = (e: MouseEvent) => {
    const el = e.target as Element | null;
    send("right_click", `on ${el?.tagName.toLowerCase() ?? "page"}`);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const name = e.repeat ? null : shortcutName(e);
    if (name) send("shortcut", name);
  };

  // Typing in the question box: one row per burst, not one per key
  let typing: { start: number; last: number; keys: number; deletions: number } | null = null;
  let typingTimer: number | undefined;
  const finishTyping = () => {
    window.clearTimeout(typingTimer);
    if (!typing) return;
    const seconds = Math.round((typing.last - typing.start) / 100) / 10;
    send("typed", `${typing.keys} edits, ${typing.deletions} deletions, ${seconds}s`);
    typing = null;
  };
  const onInput = (e: Event) => {
    if ((e.target as Element | null)?.id !== "question") return;
    const now = Date.now();
    typing ??= { start: now, last: now, keys: 0, deletions: 0 };
    typing.last = now;
    typing.keys += 1;
    if ((e as InputEvent).inputType?.startsWith("delete")) typing.deletions += 1;
    window.clearTimeout(typingTimer);
    typingTimer = window.setTimeout(finishTyping, TYPING_PAUSE_MS);
  };

  let resizeTimer: number | undefined;
  const onResize = () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => send("window_resize", windowSize()), RESIZE_PAUSE_MS);
  };

  const onPrint = () => send("print");

  send("page_open", `${windowSize()}; ${navigator.userAgent}`);

  // capture: true = we hear the event first, even if a component stops it from spreading
  document.addEventListener("click", onClick, true);
  document.addEventListener("copy", onCopy, true);
  document.addEventListener("cut", onCopy, true);
  document.addEventListener("paste", onPaste, true);
  document.addEventListener("contextmenu", onContextMenu, true);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("input", onInput, true);
  window.addEventListener("resize", onResize);
  window.addEventListener("beforeprint", onPrint);
  window.addEventListener("pagehide", finishTyping);
  return () => {
    window.clearTimeout(typingTimer);
    window.clearTimeout(resizeTimer);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("copy", onCopy, true);
    document.removeEventListener("cut", onCopy, true);
    document.removeEventListener("paste", onPaste, true);
    document.removeEventListener("contextmenu", onContextMenu, true);
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("input", onInput, true);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("beforeprint", onPrint);
    window.removeEventListener("pagehide", finishTyping);
  };
}
