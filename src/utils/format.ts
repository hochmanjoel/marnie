const TZ = process.env.TZ || "UTC";

/**
 * Format a date/time string for display in Signal messages.
 * Examples: "Apr 1 @ 1p", "Apr 1 @ 2:15p", "Apr 1" (no time)
 * All times are displayed in the configured `TZ`.
 */
export function formatDateTime(isoString: string, timeZone: string = TZ): string {
  if (!isoString) return "";
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return isoString;

  const month = date.toLocaleString("en-US", { month: "short", timeZone });
  const day = date.toLocaleString("en-US", { day: "numeric", timeZone });

  // Extract hours/minutes in the configured timezone
  const hourStr = date.toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone });
  const minStr = date.toLocaleString("en-US", { minute: "2-digit", timeZone });
  const hours = parseInt(hourStr, 10);
  const minutes = parseInt(minStr, 10);

  // Midnight means the source was a date-only value — omit time portion
  if (hours === 0 && minutes === 0) {
    return `${month} ${day}`;
  }

  // Compact time format: "1p" instead of "1:00 PM", "2:15p" when minutes matter
  const period = hours >= 12 ? "p" : "a";
  const displayHour = hours % 12 || 12;
  const timeStr = minutes === 0
    ? `${displayHour}${period}`
    : `${displayHour}:${String(minutes).padStart(2, "0")}${period}`;

  return `${month} ${day} @ ${timeStr}`;
}

/**
 * Format a date-only string (YYYY-MM-DD or ISO) for display.
 * Example: "Apr 1"
 */
export function formatDate(dateString: string, timeZone: string = TZ): string {
  if (!dateString) return "";
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return dateString;

  const month = date.toLocaleString("en-US", { month: "short", timeZone });
  const day = date.toLocaleString("en-US", { day: "numeric", timeZone });
  return `${month} ${day}`;
}
