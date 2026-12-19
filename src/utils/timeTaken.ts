// How long a child took on an assignment, next to the time allowed.
//
// The database counts the time (practice_assignments.minutes_taken): whole minutes from
// the start of the attempt to the moment the work was handed in, never fewer than one.
// The limit is not enforced: work that comes in late is recorded, not refused. Nothing
// is recorded for an assignment completed before 2026-12-13, or marked completed
// without a quiz session.
export interface TimeTaken {
  text: string;
  /** The child went past the time allowed. */
  over: boolean;
}

/** A length of time in minutes, in the unit that reads best. */
function duration(minutes: number): string {
  const rounded = (value: number) => String(Number(value.toFixed(1)));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 60 * 48) return `${rounded(minutes / 60)} hours`;
  return `${rounded(minutes / (60 * 24))} days`;
}

/** The time taken as a sentence, or null when none was recorded. */
export function describeTimeTaken(
  minutes: number | null | undefined,
  allowedMinutes: number | null | undefined,
): TimeTaken | null {
  if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes < 1) return null;
  const allowed = typeof allowedMinutes === "number" && allowedMinutes > 0 ? allowedMinutes : null;
  if (allowed === null || minutes <= allowed) {
    return {
      text: allowed === null ? duration(minutes) : `${duration(minutes)} of ${allowed} min allowed`,
      over: false,
    };
  }
  return {
    text: `${duration(minutes)}, ${duration(minutes - allowed)} over the ${allowed} allowed`,
    over: true,
  };
}
