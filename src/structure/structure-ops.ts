import {
  registerBuiltinCommands,
  type DocumentModel,
  type ElementId,
  type SceneView,
} from '@sudobility/writing_core';
import type { ScriptEditorHost } from '../editing/editor-host';
import { plainToYIndex } from '../editing/positions';

const SYNOPSIS_ID = 'scene.setSynopsis';

/**
 * Registers `writing_core`'s built-in commands (`scene.setSynopsis`,
 * `scene.move`, `scene.setOmitted`, ...). The registry is process-wide, so
 * calling it again is free.
 */
export function ensureStructureCommands(): void {
  registerBuiltinCommands();
}
ensureStructureCommands();

/** Where a dragged scene lands: before a scene, or after the last scene. */
export type SceneDrop = { before: string } | { after: string };

export function setSynopsis(
  host: ScriptEditorHost,
  sceneId: string,
  value: string
): boolean {
  ensureStructureCommands();
  const cur = host.model.scene(sceneId as ElementId);
  if (!cur || cur.synopsis.plain === value) return false;
  return host.execute(
    [{ id: SYNOPSIS_ID, params: { scene: sceneId, value } }],
    { kind: 'local-command' }
  ).ok;
}

/** Replace the scene heading element's whole text through `text.replaceRange`. */
export function setHeadingText(
  host: ScriptEditorHost,
  sceneId: string,
  value: string
): boolean {
  const el = host.model.element(sceneId as ElementId);
  if (!el || el.text.plain === value) return false;
  const end = plainToYIndex(
    el.text.embeds.map(e => e.at),
    el.text.plain.length
  );
  return host.execute(
    [
      {
        id: 'text.replaceRange',
        params: {
          range: {
            anchor: { elementId: sceneId, offset: 0 },
            head: { elementId: sceneId, offset: end },
          },
          text: value,
        },
      },
    ],
    { kind: 'local-command' }
  ).ok;
}

/** One `scene.move` per drop (never batched: commands other than element.insert read a stale model inside a batch). */
export function moveScene(
  host: ScriptEditorHost,
  sceneId: string,
  drop: SceneDrop
): boolean {
  const to = 'before' in drop ? { before: drop.before } : { after: drop.after };
  if (('before' in drop ? drop.before : drop.after) === sceneId) return false;
  return host.execute(
    [{ id: 'scene.move', params: { scenes: [sceneId], to } }],
    { kind: 'local-command' }
  ).ok;
}

/**
 * Move a scene one place earlier (`-1`) or later (`1`) in `scenes`, as a drop
 * would: "after the next scene" is "before the one after it", or the end of
 * the script.
 */
export function moveSceneBy(
  host: ScriptEditorHost,
  scenes: readonly SceneView[],
  sceneId: string,
  delta: -1 | 1
): boolean {
  const i = scenes.findIndex(s => s.id === sceneId);
  if (i < 0) return false;
  if (delta < 0)
    return i > 0
      ? moveScene(host, sceneId, { before: scenes[i - 1]!.id })
      : false;
  if (i + 1 >= scenes.length) return false;
  return moveScene(
    host,
    sceneId,
    i + 2 < scenes.length
      ? { before: scenes[i + 2]!.id }
      : { after: scenes[i + 1]!.id }
  );
}

/**
 * A scene dropped on the `at` side of the scene `over` (a drag on the web):
 * "after scene i" is "before scene i + 1", or the end of the script, so the
 * drop indicator and the command agree. Dropping a scene where it already is
 * does nothing.
 */
export function dropScene(
  host: ScriptEditorHost,
  scenes: readonly SceneView[],
  moving: string,
  over: string,
  at: 'before' | 'after'
): boolean {
  const i = scenes.findIndex(s => s.id === over);
  const target: SceneDrop =
    at === 'before'
      ? { before: over }
      : i + 1 < scenes.length
        ? { before: scenes[i + 1]!.id }
        : { after: over };
  if ('before' in target && target.before === moving) return false;
  return moveScene(host, moving, target);
}

/** The label a scene shows: its number, or its place in the script. */
export function sceneLabel(s: SceneView): string {
  return s.number ?? (s.index >= 0 ? String(s.index + 1) : '');
}

function sceneHeadingStyle(model: DocumentModel): string {
  const first = model.scenes()[0];
  if (first) return String(model.element(first.id)!.style);
  return (
    model.template().styles.find(s => s.role === 'sceneHeading')?.id ??
    'st_scene_heading'
  );
}

/** Append a new scene heading at the end of the script; returns its element id. */
export function appendScene(
  host: ScriptEditorHost,
  text = 'INT. NEW SCENE - DAY'
): string | null {
  const r = host.execute(
    [
      {
        id: 'element.insert',
        params: { style: sceneHeadingStyle(host.model), text },
      },
    ],
    { kind: 'local-command' }
  );
  return r.ok ? (r.effects.inserted[0] ?? null) : null;
}

/** Row-memo key: everything a row shows, as primitives, so a keystroke elsewhere re-renders nothing. */
export function sceneSignature(s: SceneView): string {
  return `${s.id}|${s.headingText}|${s.number ?? ''}|${s.index}|${s.synopsis.plain}|${s.omitted ? 1 : 0}|${s.color ?? ''}`;
}

/** Omit or restore a whole scene (`scene.setOmitted`); returns false when the command refused. */
export function setSceneOmitted(
  host: ScriptEditorHost,
  sceneId: string,
  omitted: boolean
): boolean {
  return host.execute(
    [{ id: 'scene.setOmitted', params: { scene: sceneId, omitted } }],
    { kind: 'local-command' }
  ).ok;
}
