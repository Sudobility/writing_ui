import { act, fireEvent, screen } from '@testing-library/react';

// The design system's `Select` (a button and a popup list) in jsdom, which
// lacks the few DOM methods the popup calls.
const proto = Element.prototype as unknown as Record<string, unknown>;
proto.scrollIntoView ??= () => {};
proto.hasPointerCapture ??= () => false;
proto.releasePointerCapture ??= () => {};
proto.setPointerCapture ??= () => {};

/** Opens the dropdown from its trigger and returns its options. */
export function openSelect(trigger: HTMLElement): HTMLElement[] {
  act(() => trigger.focus());
  fireEvent.keyDown(trigger, { key: 'Enter' });
  return screen.getAllByRole('option');
}

/** Opens the dropdown and takes the option whose text matches. */
export function chooseOption(trigger: HTMLElement, text: string | RegExp) {
  const option = openSelect(trigger).find(o =>
    typeof text === 'string'
      ? o.textContent === text
      : text.test(o.textContent ?? '')
  );
  if (!option) throw new Error(`no option ${String(text)}`);
  fireEvent.click(option);
}
