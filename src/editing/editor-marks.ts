import {
  assignNumbers,
  contextPass,
  formatNumberLabel,
  resolveStyle,
  type DocumentModel,
  type ElementView,
} from '@sudobility/writing_core';

// What a script editor shows beside the text, read from the model. Both
// editors (web and React Native) draw these; how they draw them differs.

/** Scene number labels by scene heading id, for the gutter; empty unless scene numbering is enabled in the template. */
export function sceneNumberLabels(model: DocumentModel): Map<string, string> {
  const out = new Map<string, string>();
  const t = model.template();
  if (!t.styles.some(st => st.id === t.sceneNumbering.styleId)) return out;
  if (!resolveStyle(t, t.sceneNumbering.styleId).numbering?.enabled) return out;
  for (const [id, a] of assignNumbers(model).labels) {
    if (model.element(id)?.role === 'sceneHeading' && a.label.custom !== '')
      out.set(String(id), formatNumberLabel(a.label));
  }
  return out;
}

/**
 * The cues that get "(CONT'D)", as the page view and the print show it: the
 * same character speaks again in the scene after an interruption. It is
 * shown, not stored, so it comes and goes as the script changes around the cue.
 */
export function continuedCues(model: DocumentModel): Set<string> {
  const out = new Set<string>();
  const t = model.template();
  if (!t.pagination.automaticContinueds.enabled || !t.continueds.cont)
    return out;
  try {
    for (const [id, c] of contextPass(model, t as never, assignNumbers(model))
      .contexts)
      if (c.autoContinued) out.add(String(id));
  } catch {
    // a template the layout cannot read: no marks, the editor still works
  }
  return out;
}

/**
 * Open comments per element: scene / element anchors point at their element;
 * a range note lives on the element carrying its `n:<noteId>` mark. Only
 * active comments (pending / todo) count; rejected and completed are hidden.
 */
export function openCommentCounts(
  model: DocumentModel,
  elements: readonly ElementView[]
): Map<string, number> {
  const rangeHost = new Map<string, string>();
  for (const el of elements)
    for (const run of el.text.runs)
      for (const k of Object.keys(run.attrs))
        if (k.startsWith('n:')) rangeHost.set(k.slice(2), String(el.id));
  const counts = new Map<string, number>();
  for (const n of model.notes()) {
    if (n.status === 'rejected' || n.status === 'completed') continue;
    const elId =
      n.anchor.kind === 'element' || n.anchor.kind === 'scene'
        ? String(n.anchor.elementId)
        : n.anchor.kind === 'range'
          ? rangeHost.get(String(n.id))
          : undefined;
    if (elId) counts.set(elId, (counts.get(elId) ?? 0) + 1);
  }
  return counts;
}
