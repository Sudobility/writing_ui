import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cssFontFamily,
  emuToIn,
  loadLayoutEngine,
  pageGeometry,
  useLayout,
} from '../src';
import { createMemoryHost, type MemoryHost } from './memory-host';

let host: MemoryHost;
beforeEach(() => {
  host = createMemoryHost();
});
afterEach(() => {
  host.dispose();
});

describe('geometry', () => {
  it('converts EMU to inches and reads the text column from the template', () => {
    expect(emuToIn(914400)).toBe(1);
    const g = pageGeometry(host.model);
    expect(g.textWidthIn).toBeCloseTo(6, 5);
    expect(g.linesPerInch).toBe(6);
  });

  it('maps template font families to CSS lists', () => {
    expect(cssFontFamily('courier-screenplay')).toContain('Courier Prime');
    expect(cssFontFamily('times')).toContain('Times New Roman');
    expect(cssFontFamily('georgia')).toContain('Georgia');
    expect(cssFontFamily('arial')).toContain('Arial');
    expect(cssFontFamily('calibri')).toContain('Calibri');
    expect(cssFontFamily('something-else')).toBe('inherit');
  });
});

describe('useLayout', () => {
  it('loads the engine once and lays the document out into pages', async () => {
    expect(loadLayoutEngine()).toBe(loadLayoutEngine());
    const { result } = renderHook(() => useLayout(host, { debounceMs: 5 }));
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.pageCount).toBe(1);
    expect(result.current.pages).toHaveLength(1);
    expect(result.current.layout).not.toBeNull();
  });

  it('goes stale on an edit and recomputes after the debounce', async () => {
    const { result } = renderHook(() => useLayout(host, { debounceMs: 5 }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const before = result.current.layout;
    act(() => {
      host.execute([
        { id: 'element.insert', params: { style: 'st_action', text: 'More.' } },
      ]);
    });
    expect(result.current.status).toBe('stale');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.layout).not.toBe(before);
  });

  it('is inert when disabled or without a host', async () => {
    const off = renderHook(() => useLayout(host, { enabled: false }));
    const none = renderHook(() => useLayout(null));
    await new Promise(r => setTimeout(r, 30));
    expect(off.result.current.status).toBe('loading');
    expect(none.result.current.layout).toBeNull();
  });
});
