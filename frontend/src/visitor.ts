// A random id for this browser, sent with every question so one person's questions can be read
// together. No name and no login. A different browser, or cleared site data, gets a new id.

const KEY = "secqa-visitor";

function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function load(): string {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && /^[A-Za-z0-9_-]{8,64}$/.test(saved)) return saved;
    const id = newId();
    localStorage.setItem(KEY, id);
    return id;
  } catch {
    return newId(); // storage blocked (private window): an id for this visit only
  }
}

export const VISITOR_ID = load();
