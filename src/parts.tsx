import type { ReactNode } from 'react';
import { UI_PLATFORM } from '@sudobility/ui';
import {
  Text,
  type UiKeyboardEvent,
  type UiPointerEvent,
} from '@sudobility/ui/components';

const WEB = UI_PLATFORM === 'web';

/** `onClick` of a button or a text inside a pressable row or card: the press stays with it. */
export const pressOnly =
  (press: (at: { x: number; y: number }) => void) => (e: UiPointerEvent) => {
    e.stopPropagation();
    press({ x: e.clientX, y: e.clientY });
  };

/**
 * A text that is pressed to edit it (a synopsis, a card's heading); the
 * press does not reach the row or card around it. The contract's pressable
 * `Text` with `pressRole='none'`: a plain text that takes a press, never a
 * link (no role, and on the web no tab stop and no Enter key), as both old
 * libraries had it. The web's element is a `div` whose classes are its
 * whole look.
 */
export function PressText({
  className,
  testID,
  title,
  numberOfLines,
  onPress,
  children,
}: {
  className?: string;
  testID?: string;
  /** Web only: the browser's tooltip. */
  title?: string;
  /**
   * Cut after this many lines. Pass it on React Native only: the web
   * truncates with classes (the contract would add an inline style there).
   */
  numberOfLines?: number;
  onPress(): void;
  children: ReactNode;
}) {
  return (
    <Text
      bare
      as='div'
      pressRole='none'
      className={className}
      testID={testID}
      title={title}
      numberOfLines={numberOfLines}
      onClick={pressOnly(onPress)}
    >
      {children}
    </Text>
  );
}

/**
 * `onKeyDown` of an inline field (a heading, a synopsis): Enter commits,
 * Escape cancels. In a multiline field Shift+Enter is a new line on the
 * web, and on React Native every Enter is (the field commits when it loses
 * focus there).
 */
export const fieldKeys =
  (commit: () => void, cancel?: () => void, multiline = false) =>
  (e: UiKeyboardEvent) => {
    if (e.key === 'Enter' && !(multiline && (e.shiftKey || !WEB))) {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') cancel?.();
  };
