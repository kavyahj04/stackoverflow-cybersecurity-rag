// Types mirror rag/api/schemas.py. Every call goes through post()/get() so errors look the same everywhere.
import { VISITOR_ID } from "./visitor";

export interface Source {
  n: number;
  answer_id: number;
  question_id: number;
  thread_title: string;
  url: string;
  thread_url: string;
  votes: number;
  accepted: boolean;
  year: number;
  text: string;
}

export interface AnswerResult {
  request_id: string | null;
  question: string;
  found: boolean;
  text: string;
  age_note: string | null;
  sources: Source[];
  context_sources: Source[];
  retrieval: {
    exact_match: boolean;
    best_distance: number | null;
    threads_searched: number;
    threads_in_context: number;
  };
  citations: { invalid_removed: number[]; uncited_sentences: number };
  usage: {
    model: string | null;
    prompt_tokens: number;
    completion_tokens: number;
    cut_off: boolean;
    seconds: number | null;
  };
}

export interface Thread {
  question_id: number;
  title: string;
  url: string;
  excerpt: string;
  votes: number;
  answers: number;
  has_accepted: boolean;
  year: number;
  match: "exact" | "dense";
  distance: number | null;
  relevant: boolean;
}

export interface SearchResult {
  request_id: string | null;
  query: string;
  threads: Thread[];
}

export interface Info {
  threads: number;
  llm_model: string;
  embedding_model: string;
  context: string;
  max_question_chars: number;
}

// Where the API lives. Empty: the same address as the page (local dev proxy, or the API serving the page).
// On Vercel: set VITE_API_URL to the Render address, e.g. https://secqa-api.onrender.com
export const API_URL = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(message: string, public status: number, public requestId?: string) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(API_URL + path, init);
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError("Can't reach the server. If nobody has used it for a while it may be starting up: " +
      "please try again in a minute.", 0);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = typeof body?.detail === "string" ? body.detail : `Request failed (${response.status}).`;
    throw new ApiError(detail, response.status, body?.request_id ?? response.headers.get("X-Request-ID") ?? undefined);
  }
  return body as T;
}

function post<T>(path: string, data: unknown, signal?: AbortSignal): Promise<T> {
  return request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal,
  });
}

export const ask = (question: string, signal?: AbortSignal) =>
  post<AnswerResult>("/api/ask", { question, visitor_id: VISITOR_ID }, signal);

export const search = (query: string, signal?: AbortSignal) =>
  post<SearchResult>("/api/search", { query, visitor_id: VISITOR_ID }, signal);

export const getInfo = () => request<Info>("/api/info");

export interface TabEvent {
  request_id: string | null;
  event: "left" | "returned" | "closed";
  how: "tab" | "window";
  away_seconds?: number;
}

export interface SectionView {
  request_id: string | null;
  section: string;
  seconds: number;
}

/** Fire and forget. keepalive lets the request finish even if the page is hidden or being closed. */
function track(path: string, data: object): void {
  fetch(API_URL + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, visitor_id: VISITOR_ID }),
    keepalive: true,
  }).catch(() => {
    /* tracking must never show an error to the person */
  });
}

export const sendTabEvent = (event: TabEvent) => track("/api/events", event);

export const sendSectionView = (view: SectionView) => track("/api/sections", view);

export interface Action {
  request_id: string | null;
  action: "page_open" | "click" | "copy" | "cut" | "paste" | "typed" | "right_click" | "shortcut"
    | "window_resize" | "print";
  detail?: string;
}

/** client_time is the person's own clock, so the moment is right even if the request arrives late. */
export const sendAction = (action: Action) =>
  track("/api/actions", { ...action, detail: action.detail?.slice(0, 300), client_time: new Date().toISOString() });
