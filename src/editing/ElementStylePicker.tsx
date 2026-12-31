import { UI_PLATFORM } from '@sudobility/ui';
import {
  Box,
  Pressable,
  ScrollArea,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Text,
  cn,
} from '@sudobility/ui/components';
import { useRef } from 'react';
import { useTexts } from '../host';
import { fill } from '../texts';
import type { ScriptEditorHost } from './editor-host';
import { getSelectionStore } from './selection-store';
import { MIXED_STYLES, columnOf, useStylePicker } from './style-picker';

/**
 * Lists the template's styles, shows the current element's style and applies
 * a choice to the selected element(s). One picker, two controls:
 *
 * - Web: the design system's dropdown (`Select`; trigger `style-picker`,
 *   class `wui-style-picker`). Each style names its column and its shortcut;
 *   "no selection" and "mixed" show in place of a value. After a choice the
 *   keyboard goes back to the editor.
 * - React Native: a horizontally scrolling bar of chips
 *   (`style-picker-<styleId>`), one tap per style, the chosen one marked.
 */
export interface ElementStylePickerProps {
  host: ScriptEditorHost;
  /** Web: classes of the dropdown's trigger. React Native: classes of the bar. */
  className?: string;
  disabled?: boolean;
}

const WEB = UI_PLATFORM === 'web';

export function ElementStylePicker({
  host,
  className,
  disabled,
}: ElementStylePickerProps) {
  const texts = useTexts().stylePicker;
  const { template, styles, ids, value, apply } = useStylePicker(host);
  const off = disabled || ids.length === 0;
  /** A style was just chosen from the open dropdown: the keyboard goes back to the editor as it closes. */
  const chose = useRef(false);

  const options = styles.map(s => {
    const id = String(s.id);
    const column = columnOf(template, id);
    const name = column ? fill(texts.column, { name: s.name, column }) : s.name;
    return {
      value: id,
      column,
      // The web's list also names the style's shortcut.
      label:
        WEB && s.shortcut !== null
          ? name + fill(texts.shortcut, { key: s.shortcut })
          : name,
      hint: fill(texts.setStyle, { name: s.name }),
    };
  });

  if (WEB)
    return (
      <Select
        // "No selection" and "mixed" are not styles: the placeholder says them.
        value={value && value !== MIXED_STYLES ? value : undefined}
        disabled={off}
        onValueChange={styleId => {
          chose.current = true;
          apply(styleId);
        }}
      >
        <SelectTrigger
          className={cn(
            'wui-style-picker rounded border border-input bg-background px-1 text-[13px] text-foreground',
            className
          )}
          aria-label={texts.label}
          testID='style-picker'
          disabled={off}
          // A letter typed on the closed, focused dropdown is not a choice (its type-ahead would restyle the
          // selected element): the key is taken before the dropdown reads it. Space still opens it.
          onKeyDown={e => {
            if (
              e.key.length === 1 &&
              e.key !== ' ' &&
              !e.ctrlKey &&
              !e.metaKey &&
              !e.altKey
            )
              e.preventDefault();
          }}
        >
          <SelectValue
            placeholder={value === MIXED_STYLES ? texts.mixed : texts.none}
          />
        </SelectTrigger>
        <SelectContent
          // As the dropdown closes after a choice, the keyboard goes to the editor instead of back to the trigger.
          // Closed without a choice (Escape), the trigger keeps it.
          onCloseAutoFocus={e => {
            const back = chose.current
              ? getSelectionStore(host).focusEditor
              : undefined;
            chose.current = false;
            if (!back) return;
            e.preventDefault();
            back();
          }}
        >
          {options.map(o => (
            <SelectItem
              key={o.value}
              value={o.value}
              data={{ column: o.column || undefined }}
            >
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );

  return (
    <ScrollArea
      className={cn('grow-0', className)}
      testID='style-picker'
      direction='horizontal'
      hideScrollbar
      keyboardShouldPersistTaps='always'
    >
      <Box className='flex-row gap-1.5 px-2 py-1.5'>
        {options.map(o => {
          const chosen = value === o.value;
          return (
            <Pressable
              key={o.value}
              testID={`style-picker-${o.value}`}
              disabled={off}
              onClick={() => apply(o.value)}
              // The chosen one in the primary colour.
              // Dimmed here (0.4), not by the pressable's own half opacity on top of it.
              dimDisabled={false}
              className={cn(
                'rounded-full border px-2.5 py-1.5',
                chosen ? 'border-primary bg-primary' : 'border-border bg-muted',
                off && 'opacity-40'
              )}
              aria-label={o.hint}
              aria-selected={chosen}
            >
              <Text
                className={cn(
                  'text-xs',
                  chosen ? 'text-primary-foreground' : 'text-foreground'
                )}
              >
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </Box>
    </ScrollArea>
  );
}
