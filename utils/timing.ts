/**
 * Lightweight timing instrumentation for diagnosing where a run's wall-clock
 * time actually goes — added after a CI run blew the 60-minute job timeout on
 * just 15 slots (~4 min/slot vs ~10s locally), which no amount of guessing at
 * timeout values was going to explain. Every line is a plain console.log, so
 * it shows up live in the CI step log even if the job is later force-cancelled
 * (which is how we still get data from a run that never reaches upload-artifact).
 *
 * Format: `[t HH:MM:SS.mmm] <label>: <ms>ms` — the absolute timestamp lets you
 * line entries up against the 60-minute cancellation point; the delta tells you
 * which single action was expensive.
 */

/** Absolute wall-clock stamp (HH:MM:SS.mmm, UTC) for correlating against the job timeout. */
function stamp(): string {
  return new Date().toISOString().slice(11, 23);
}

/** Log a pre-measured duration (use when you can't wrap the call, e.g. a caught failure). */
export function logTiming(label: string, ms: number): void {
  console.log(`[t ${stamp()}] ${label}: ${ms}ms`);
}

/** Time an async operation and log its duration, whether it resolves or throws. */
export async function timed<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const start = Date.now();
  try {
    return await fn();
  } finally {
    logTiming(label, Date.now() - start);
  }
}
