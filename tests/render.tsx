import type { ReactElement, ReactNode } from 'react';
import { render, type RenderOptions } from '@testing-library/react';
import { WritingUiProvider, type WritingUiHost } from '../src';

/**
 * Renders inside the provider, as a host app would. The provider is RTL's
 * `wrapper`, so `rerender` keeps it (and the component's state).
 */
export function renderWithHost(
  ui: ReactElement,
  host: WritingUiHost = {},
  options?: Omit<RenderOptions, 'wrapper'>
) {
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <WritingUiProvider {...host}>{children}</WritingUiProvider>
  );
  return render(ui, { ...options, wrapper: Wrapper });
}
