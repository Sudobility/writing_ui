import type { EditorSurface } from './EditorSurface.types';

/** What the web leaves read from `EditorSurface.internal`. */
export interface WebSurface {
  container: HTMLElement | null;
  page: HTMLElement | null;
  setContainer(el: HTMLDivElement | null): void;
  setPage(el: HTMLDivElement | null): void;
  /** Changes when the whole page must be rebuilt (a browser edit changed the block structure). */
  domEpoch: number;
}

export const webSurface = (surface: EditorSurface): WebSurface =>
  surface.internal as WebSurface;
