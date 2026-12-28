/**
 * Generates a DOM-safe unique id with the given prefix, retrying with a
 * counter when the random/time suffix collides with an existing id.
 */
export function makeUniqueId(prefix: string, existing: Iterable<string>): string {
  const taken = new Set(existing);
  const base = `${prefix}_${Date.now().toString(36).slice(-5)}`;
  if (!taken.has(base)) return base;
  let counter = 2;
  while (taken.has(`${base}_${counter}`)) counter += 1;
  return `${base}_${counter}`;
}
