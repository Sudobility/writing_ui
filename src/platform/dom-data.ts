/** `data-*` attributes of a web leaf, keyed in camel case; null and undefined are left out. */
export type DomData = Record<string, string | number | null | undefined>;

/** `{ sceneId: 'x' }` → `{ 'data-scene-id': 'x' }`; a null or undefined value is left out. */
export function dataAttributes(data: DomData | undefined) {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(data ?? {})) {
    if (value !== null && value !== undefined)
      out[`data-${name.replace(/[A-Z]/g, m => '-' + m.toLowerCase())}`] =
        String(value);
  }
  return out;
}
