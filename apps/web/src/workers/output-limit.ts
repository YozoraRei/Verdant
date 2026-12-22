export const MAX_OUTPUT_CHARS = 2_000;
export const MAX_OUTPUT_PER_SECOND = 100;

export function clipOutput(text: string): string {
  return text.length > MAX_OUTPUT_CHARS ? text.slice(0, MAX_OUTPUT_CHARS) + " …(đã cắt bớt)" : text;
}

/** Returns what to send for one printed line: the clipped line, one notice when throttling starts, or null. */
export function createOutputLimiter(now: () => number = Date.now) {
  let windowStart = 0;
  let count = 0;
  return (text: string): string | null => {
    if (now() - windowStart >= 1000) { windowStart = now(); count = 0; }
    count += 1;
    if (count <= MAX_OUTPUT_PER_SECOND) return clipOutput(text);
    return count === MAX_OUTPUT_PER_SECOND + 1 ? "…(output quá nhanh, một số dòng bị bỏ qua)" : null;
  };
}
