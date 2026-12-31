/**
 * Every string the components show, in English. A host app overrides any of
 * them through `WritingUiProvider texts` (usually built from its i18n);
 * the components never import an i18n library.
 *
 * Grouped by area. A text that takes values uses `{name}` placeholders and is
 * filled with `fill()`.
 */
import { UI_PLATFORM } from '@sudobility/ui';

export interface WritingTexts {
  /** What a scene shows in both the navigator and the index cards. */
  scenes: {
    untitled: string;
    omitted: string;
    addSynopsis: string;
    synopsisLabel: string;
    headingLabel: string;
    /** Web: the tooltip of a synopsis that can be edited in place. */
    editSynopsisHint: string;
    /** Web: the tooltip of a card's heading. */
    editHeadingHint: string;
  };
  navigator: {
    /** The accessible name of the list. */
    label: string;
    empty: string;
    omitScene: string;
    restoreScene: string;
    moveUp: string;
    moveDown: string;
  };
  cards: {
    across: string;
    countOne: string;
    countOther: string;
    add: string;
    /** The heading a card added with "Add card" starts with. */
    newSceneHeading: string;
    /** The accessible name of the grid. */
    label: string;
    /** React Native: the two buttons of a card, and of the "cards across" stepper. */
    moveEarlier: string;
    moveLater: string;
    fewerAcross: string;
    moreAcross: string;
  };
  stylePicker: {
    label: string;
    none: string;
    mixed: string;
    /** `{name}` is the style, `{column}` its column (1 or 2). */
    column: string;
    /** React Native: the accessible name of a style's chip; `{name}` is the style. */
    setStyle: string;
    /** Appended to a style with a shortcut on the web; `{key}` is its number. */
    shortcut: string;
  };
  /** The script editor and the page view. */
  editor: {
    placeholder: string;
    layingOut: string;
    layoutError: string;
    /** `{message}` is the error's own message. */
    layoutErrorDetail: string;
    commentsOne: string;
    commentsOther: string;
    viewStoryboard: string;
    /** Names the character-name completion list. */
    characters: string;
    tabToChange: string;
    /** The name of a collaborator who has none. */
    guest: string;
  };
}

export const DEFAULT_WRITING_TEXTS: WritingTexts = {
  scenes: {
    untitled: '(untitled scene)',
    omitted: 'OMITTED',
    addSynopsis: 'Add synopsis',
    synopsisLabel: 'Synopsis',
    headingLabel: 'Scene heading',
    editSynopsisHint: 'Click to edit the synopsis',
    editHeadingHint: 'Click to edit the heading',
  },
  navigator: {
    label: 'Scene navigator',
    empty: 'No scenes yet.',
    omitScene: 'Omit scene',
    restoreScene: 'Restore scene',
    moveUp: 'Move scene up',
    moveDown: 'Move scene down',
  },
  cards: {
    across: 'Cards across',
    countOne: '{count} card',
    countOther: '{count} cards',
    add: 'Add card',
    newSceneHeading: 'INT. NEW SCENE - DAY',
    label: 'Index cards',
    moveEarlier: 'Move scene earlier',
    moveLater: 'Move scene later',
    fewerAcross: 'Fewer cards across',
    moreAcross: 'More cards across',
  },
  stylePicker: {
    label: 'Element style',
    none: '—',
    mixed: 'Mixed',
    // Each platform keeps the wording of its old library.
    column:
      UI_PLATFORM === 'web'
        ? '{name} · column {column}'
        : '{name} · col {column}',
    setStyle: 'Set style {name}',
    shortcut: ' (⌘{key})',
  },
  editor: {
    placeholder: 'Start writing…',
    layingOut: 'Laying out pages…',
    layoutError: 'Could not lay out the document',
    layoutErrorDetail: 'Could not lay out the document: {message}',
    commentsOne: '{count} comment',
    commentsOther: '{count} comments',
    viewStoryboard: 'View storyboard',
    characters: 'Characters',
    tabToChange: 'Tab to change',
    guest: 'Guest',
  },
};

/** Fill `{name}` placeholders in a text. */
export function fill(
  text: string,
  values: Record<string, string | number>
): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match
  );
}

/** Picks the `<key>One` or `<key>Other` text for a count, filling `{count}`. */
export function plural(
  count: number,
  one: string,
  other: string,
  values: Record<string, string | number> = {}
): string {
  return fill(count === 1 ? one : other, { ...values, count });
}

/** Deep partial, for overriding some texts of some groups. */
export type WritingTextsOverride = {
  [G in keyof WritingTexts]?: Partial<WritingTexts[G]>;
};

export function mergeTexts(
  overrides: WritingTextsOverride | undefined
): WritingTexts {
  if (!overrides) return DEFAULT_WRITING_TEXTS;
  const merged = { ...DEFAULT_WRITING_TEXTS } as Record<string, object>;
  for (const [group, values] of Object.entries(overrides)) {
    merged[group] = {
      ...(DEFAULT_WRITING_TEXTS as unknown as Record<string, object>)[group],
      ...values,
    };
  }
  return merged as unknown as WritingTexts;
}
