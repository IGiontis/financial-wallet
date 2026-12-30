import { analyticsAllowed, sendEvent } from "./analytics";
import { isStaleChunkError } from "./staleChunk";

// What broke on a reader's device, told to Google Analytics and only after a yes to it. It carries the KIND of the error and its
// place in the built files, turned into a line of code by `npm run errors:where`. Never the message: one may quote what was typed.

/** Refused on purpose, or only the connection: the app has its own answer for these. */
const EXPECTED = new Set(["OfflineActionError", "FutureDateError", "CoveredRepaidError", "AbortError", "CancelledError", "unavailable", "cancelled", "deadline-exceeded", "auth/network-request-failed"]);
/** A page that breaks over and over says so a few times, not a thousand. */
const MOST_PER_VISIT = 10;
/** What Analytics keeps of a value. */
const LONGEST = 100;

const FRAME = /\/assets\/([\w.-]+\.js):(\d+):(\d+)/g;

/** One spot for each built file the error went through, the first three; none for what is not the app's, such as an extension. */
export function errorPlace(stack: string | undefined): string {
  const files = new Set<string>();
  const spots: string[] = [];
  for (const [, file, line, column] of (stack ?? "").matchAll(FRAME)) {
    if (files.has(file)) continue;
    files.add(file);
    spots.push(`${file}:${line}:${column}`);
  }
  let place = "";
  for (const spot of spots.slice(0, 3)) {
    const longer = place ? `${place} < ${spot}` : spot;
    if (longer.length > LONGEST) break;
    place = longer;
  }
  return place;
}

/** Firebase's own code («permission-denied»), or the error's class. */
export function errorKind(error: Error): string {
  const code = (error as { code?: unknown }).code;
  return (typeof code === "string" ? code : error.name).replace(/[^\w/-]/g, "").slice(0, 40) || "Error";
}

const told = new Set<string>();

export function reportAppError(error: unknown) {
  if (!analyticsAllowed() || !(error instanceof Error) || told.size >= MOST_PER_VISIT) return;
  const kind = errorKind(error);
  const place = errorPlace(error.stack);
  if (!place || EXPECTED.has(kind) || EXPECTED.has(error.name) || isStaleChunkError(error)) return;
  const once = `${kind} ${place}`;
  if (told.has(once)) return;
  told.add(once);
  void sendEvent("code_error", { error_kind: kind, error_place: place });
}

/** Everything nothing else catches; what a screen's `ErrorBoundary` or a save catches is told from there. */
export function installErrorReport(): () => void {
  const onError = (event: ErrorEvent) => reportAppError(event.error);
  const onRejection = (event: PromiseRejectionEvent) => reportAppError(event.reason);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}
