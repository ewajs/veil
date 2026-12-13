/**
 * The library's only way to the console. Messages are tagged `[veil:area]`. Debug messages are
 * silent unless {@link setDebug} turned them on; warnings and errors always show.
 */
let debugEnabled = false;

/** Turns debug messages on or off (the demo does it under `?debug`). */
export function setDebug(enabled: boolean): void {
  debugEnabled = enabled;
}

/** Logs a debug message tagged with `area`, only when debug is on. */
export function debug(area: string, ...args: unknown[]): void {
  if (debugEnabled) console.debug(`[veil:${area}]`, ...args);
}

/** Logs a warning tagged with `area`. */
export function warn(area: string, ...args: unknown[]): void {
  console.warn(`[veil:${area}]`, ...args);
}
