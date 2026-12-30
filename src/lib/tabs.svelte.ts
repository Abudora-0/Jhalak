import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getContext, setContext, tick } from 'svelte';
import { nameOf, type OpenFile } from './file';
import { opened } from './library';

/** `version` goes up when the view has to start over. */
export interface Tab { id: number; file: OpenFile; version: number }

interface Guard { leave: () => unknown; unsaved?: () => boolean }

/** `home` puts the library over the tabs. */
export const tabs = $state({ list: [] as Tab[], current: 0, home: false });
const guards = new Map<number, Set<Guard>>();
const reopeners = new Map<number, Set<() => void>>();
let lastId = 0;

const samePath = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const currentTab = () => tabs.list.find((t) => t.id === tabs.current);
export const hasVideo = () => tabs.list.some((t) => t.file.kind === 'video');

export function show(id: number) {
  // Lets a text box or form field of the tab being left hand over what was typed
  if (id !== tabs.current) (document.activeElement as HTMLElement | null)?.blur();
  tabs.current = id;
  tabs.home = false;
  const tab = currentTab();
  if (tab) invoke('set_active', { path: tab.file.path });
}

export function step(by: number) {
  const at = tabs.list.findIndex((t) => t.id === tabs.current);
  if (tabs.list.length) show(tabs.list[(at + by + tabs.list.length) % tabs.list.length].id);
}

/** Takes over the list the app keeps for this window. `reopened` is a file that was opened again. */
export async function sync(reopened?: string) {
  const now = await invoke<{ files: OpenFile[]; active: number }>('current_tabs');
  tabs.list = now.files.map((file) => {
    const here = tabs.list.find((t) => samePath(t.file.path, file.path));
    if (here) return here;
    opened(file.path, file.kind);
    return { id: ++lastId, file, version: 0 };
  });
  const active = tabs.list[now.active];
  if (!active) return;
  show(active.id);
  if (reopened && samePath(active.file.path, reopened)) reopeners.get(active.id)?.forEach((run) => run());
}

/** Lets a view save its place, or ask about unsaved work. False means the tab stays. */
async function mayClose(tab: Tab): Promise<boolean> {
  for (const guard of guards.get(tab.id) ?? []) {
    // A question has to be asked where it can be seen
    if (guard.unsaved?.()) {
      show(tab.id);
      await tick();
    }
    if ((await guard.leave()) === false) return false;
  }
  return true;
}

export async function mayCloseAll(): Promise<boolean> {
  for (const tab of tabs.list) if (!(await mayClose(tab))) return false;
  return true;
}

function drop(tab: Tab) {
  const at = tabs.list.findIndex((t) => t.id === tab.id);
  tabs.list = tabs.list.filter((t) => t.id !== tab.id);
  if (tabs.current === tab.id) show(tabs.list[Math.min(at, tabs.list.length - 1)].id);
}

export async function close(id: number) {
  const tab = tabs.list.find((t) => t.id === id);
  if (!tab) return;
  // The last tab takes the window with it
  if (tabs.list.length === 1) return getCurrentWindow().close();
  if (!(await mayClose(tab))) return;
  invoke('close_tab', { path: tab.file.path });
  drop(tab);
}

export async function closeOthers(id: number) {
  for (const tab of tabs.list.filter((t) => t.id !== id)) await close(tab.id);
}

export async function moveOut(id: number) {
  const tab = tabs.list.find((t) => t.id === id);
  if (!tab || tabs.list.length < 2 || !(await mayClose(tab))) return;
  await invoke('move_to_window', { path: tab.file.path });
  drop(tab);
}

/** What a view needs from the tab it is in. */
export interface TabHandle {
  readonly active: boolean;
  /** Asked before the tab or window closes. Returns the way to take it back. */
  guard: (leave: Guard['leave'], unsaved?: Guard['unsaved']) => () => void;
  /** Runs when the file is opened again from outside. */
  reopened: (run: () => void) => () => void;
  /** The view moved on to another file of the folder. */
  showing: (path: string) => Promise<void>;
  /** Like `showing`, and the view starts over. */
  replace: (path: string) => Promise<void>;
  close: () => void;
}

function add<T>(map: Map<number, Set<T>>, id: number, item: T) {
  const set = map.get(id) ?? new Set<T>();
  map.set(id, set.add(item));
  return () => { set.delete(item); };
}

export function provideTab(tab: () => Tab) {
  const move = (path: string) => {
    const from = tab().file.path;
    tab().file = { ...tab().file, path, name: nameOf(path) };
    return invoke<void>('now_showing', { from, to: path });
  };
  const handle: TabHandle = {
    get active() { return tabs.current === tab().id && !tabs.home; },
    guard: (leave, unsaved) => add(guards, tab().id, { leave, unsaved }),
    reopened: (run) => add(reopeners, tab().id, run),
    showing: move,
    replace: (path) => {
      const done = move(path);
      tab().version++;
      return done;
    },
    close: () => close(tab().id),
  };
  setContext('tab', handle);
  return handle;
}

export const useTab = () => getContext<TabHandle>('tab');
