/**
 * The Timer control's one request (run ISA wall-kit F11),
 * through the app's one `call`, so the api object is unchanged. The server
 * builds the house's request itself from fixed parts; the page sends only the
 * length, a name from the list, and a fresh id so a retried tap starts one
 * timer, not two.
 */
import { call } from '../../api.ts';
import { problemOf, type TimerAnswer, type TimerStartAsk } from './flow.ts';

export const TIMER_START_URL = '/api/panel/m/map/timer-start';
export const TIMER_CANCEL_URL = '/api/panel/m/map/timer-cancel';
export const TIMER_STOP_URL = '/api/panel/m/map/timer-stop';
export const TIMER_ANNOUNCE_URL = '/api/panel/m/map/timer-announce';

/** A fresh request id: 16 random bytes as hex. */
export function requestId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export type TimerSend = (ask: TimerStartAsk) => Promise<TimerAnswer>;

export const sendTimerStart: TimerSend = async (ask) => {
  try {
    await call<{ ok: true }>(TIMER_START_URL, { method: 'POST', body: JSON.stringify({ id: requestId(), seconds: ask.seconds, name: ask.name }) });
    return { kind: 'answer', ok: true };
  } catch (error) {
    const failed = error as { status?: unknown; body?: { reason?: unknown } };
    const status = typeof failed?.status === 'number' ? failed.status : null;
    return { kind: 'answer', ok: false, problem: problemOf(status, failed?.body?.reason) };
  }
};

export const sendTimerCancel: TimerSend = async (ask) => {
  try {
    await call<{ ok: true }>(TIMER_CANCEL_URL, { method: 'POST', body: JSON.stringify({ id: requestId(), seconds: ask.seconds, name: ask.name }) });
    return { kind: 'answer', ok: true };
  } catch (error) {
    const failed = error as { status?: unknown; body?: { reason?: unknown } };
    const status = typeof failed?.status === 'number' ? failed.status : null;
    return { kind: 'answer', ok: false, problem: problemOf(status, failed?.body?.reason) };
  }
};

export const sendTimerStop = async (): Promise<void> => {
  try {
    await call<{ ok: true }>(TIMER_STOP_URL, { method: 'POST', body: JSON.stringify({}) });
  } catch {
    // Best-effort satellite alarm stop; the wall card already dismisses locally.
  }
};

export const sendTimerAnnounce = async (name: string | null): Promise<void> => {
  try {
    await call<{ ok: true }>(TIMER_ANNOUNCE_URL, { method: 'POST', body: JSON.stringify({ name }) });
  } catch {
    // Best-effort one-shot announcement when a wall timer finishes.
  }
};
