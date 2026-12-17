/**
 * One shared answer for /api/instructor/me while a page loads. Several
 * components (nav, command palette, quick actions, timeout, tour, the page
 * itself) each asked for the same thing at once: six calls, one after another
 * on the server. This hands them all the same in-flight request, and a clone
 * of the same response, for a few seconds. Same URL, same auth, same body.
 */
const WINDOW_MS = 5000;
let inFlight: { at: number; promise: Promise<Response> } | null = null;

export function fetchMeOnce(): Promise<Response> {
  const now = Date.now();
  if (!inFlight || now - inFlight.at > WINDOW_MS) {
    const promise = fetch('/api/instructor/me');
    const entry = { at: now, promise };
    inFlight = entry;
    // A failed request must not be handed to the next caller.
    promise.catch(() => { if (inFlight === entry) inFlight = null; });
  }
  return inFlight.promise.then(r => r.clone());
}
