import { useMemo } from 'react';
import { resolveStyle } from '@sudobility/writing_core';
import { wuiDebug } from './debug';
import type { ScriptEditorHost } from './editor-host';
import { getSelectionStore, useEditorSelection } from './selection-store';

/** The value of a selection whose elements have more than one style. */
export const MIXED_STYLES = '__mixed';

/** A style's column (§16): 1 or 2 in AV / BBC templates, where the style is what puts an element in a column; 0 otherwise. */
export function columnOf(
  template: ReturnType<ScriptEditorHost['model']['template']>,
  styleId: string
): 0 | 1 | 2 {
  try {
    return resolveStyle(template, styleId as never).column;
  } catch {
    return 0;
  }
}

/**
 * What both sides of the element style picker show and do: the template's
 * pickable styles, the selected elements, their one style (`''` for no
 * selection, `MIXED_STYLES` for several) and `apply`.
 */
export function useStylePicker(host: ScriptEditorHost) {
  const selection = useEditorSelection(host);
  const model = host.model;
  const template = model.template();
  const styles = template.styles.filter(
    s => (s.role as string) !== 'root' && s.id !== template.defaults.root
  );
  const ids = useMemo(() => {
    if (!selection) return [];
    const a = model.indexOf(selection.anchor.elementId as never);
    const b = model.indexOf(selection.head.elementId as never);
    if (a < 0 || b < 0) return [];
    return model
      .elements({ from: Math.min(a, b), to: Math.max(a, b) + 1 })
      .map(e => e.id);
  }, [selection, model, model.elementCount()]);

  const current = new Set(ids.map(id => String(model.element(id)?.style)));
  const value =
    current.size === 1
      ? [...current][0]!
      : current.size > 1
        ? MIXED_STYLES
        : '';

  const apply = (styleId: string) => {
    wuiDebug('picker-change', { styleId, ids: ids.map(String) });
    if (!styleId || styleId === MIXED_STYLES || ids.length === 0) return;
    const store = getSelectionStore(host);
    // Through the editor when one is mounted, so a parenthetical gets (and loses) its parentheses and the caret is
    // put between them; on its own otherwise.
    store.focusEditor?.();
    if (!store.applyStyle?.(styleId))
      host.execute(
        [{ id: 'element.setStyle', params: { elements: ids, style: styleId } }],
        { kind: 'local-command' }
      );
  };

  return { template, styles, ids, value, apply };
}
