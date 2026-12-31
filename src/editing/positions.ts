// Plain-offset <-> Y.Text-index conversion: what `structure-ops`, find/replace
// and both platforms' editors use to build `text.*` command ranges. The
// mapping between a platform's own selection (a DOM range, a `TextInput`
// selection) and a `PlainPos` lives with that platform's editor, in the app.

/**
 * Y.Text indices count embeds; `plain` offsets do not. `embedAts` are the embeds' Y.Text indices in order
 * (`TextJSON.embeds[].at`). A plain offset that lands on an embed maps to the index just after it.
 */
export function plainToYIndex(
  embedAts: readonly number[],
  plain: number
): number {
  let y = plain;
  for (const at of embedAts) {
    if (at <= y) y++;
    else break;
  }
  return y;
}

export function yIndexToPlain(embedAts: readonly number[], y: number): number {
  let n = 0;
  for (const at of embedAts) {
    if (at < y) n++;
    else break;
  }
  return y - n;
}
