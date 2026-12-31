/** What turned `before` into `after`: `before[start..end)` was replaced by `inserted`. */
export interface TextChange {
  start: number;
  end: number;
  inserted: string;
}

/**
 * The one edit between two versions of an element's text, as the common
 * prefix and suffix leave it. Both script editors read a native edit this
 * way (a browser's spelling replacement, a `TextInput`'s new value) and
 * turn it into a `text.replaceRange` command. Never splits a UTF-16
 * surrogate pair.
 */
export function textChange(before: string, after: string): TextChange {
  let start = 0;
  while (
    start < before.length &&
    start < after.length &&
    before[start] === after[start]
  )
    start++;
  if (start > 0 && /[\uDC00-\uDFFF]/.test(before[start] ?? after[start] ?? ''))
    start--;
  let suffix = 0;
  while (
    suffix < before.length - start &&
    suffix < after.length - start &&
    before[before.length - suffix - 1] === after[after.length - suffix - 1]
  )
    suffix++;
  if (suffix > 0 && /[\uDC00-\uDFFF]/.test(before[before.length - suffix]!))
    suffix--;
  return {
    start,
    end: before.length - suffix,
    inserted: after.slice(start, after.length - suffix),
  };
}
