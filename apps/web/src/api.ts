// API client. Base URL is build-time configurable for the Android shell / hosted deploys:
// VITE_API_BASE (e.g. https://api.example.com) — defaults to same-origin /api (Vite proxy in dev).
const BASE = (import.meta.env.VITE_API_BASE as string | undefined) || "";
export function getToken(): string | null { return localStorage.getItem("tp_token"); }
export function setToken(t: string | null): void { t ? localStorage.setItem("tp_token", t) : localStorage.removeItem("tp_token"); }

export class ApiError extends Error { status: number; code: string; constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; } }

export async function api<T = Record<string, unknown>>(method: string, path: string, data?: unknown): Promise<T> {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
    body: data !== undefined ? JSON.stringify(data) : undefined,
  });
  const text = await r.text();
  const json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!r.ok) throw new ApiError(r.status, String(json.error || "ERROR"), String(json.message || r.statusText));
  return json as T;
}

// Offline-tolerant answer queue (DECISIONS: answers auto-save locally and sync).
const QUEUE_KEY = "tp_answer_queue";
export interface QueuedAnswer { attemptId: string; questionId: string; optionId: string }
export function queueAnswer(a: QueuedAnswer): void {
  const q = loadQueue().filter((x) => !(x.attemptId === a.attemptId && x.questionId === a.questionId));
  q.push(a); localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
}
export function loadQueue(): QueuedAnswer[] { try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]") as QueuedAnswer[]; } catch { return []; } }
export async function flushQueue(): Promise<void> {
  const q = loadQueue(); const remaining: QueuedAnswer[] = [];
  for (const a of q) {
    try { await api("PUT", `/api/student/attempts/${a.attemptId}/answers`, { question_id: a.questionId, option_id: a.optionId }); }
    catch { remaining.push(a); }
  }
  localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
}
