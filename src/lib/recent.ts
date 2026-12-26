const KEEP = 200;

/** Remembers one thing about each recent file, newest first. */
export function recent<T>(key: string) {
  const read = (): [path: string, value: T][] => {
    try { return JSON.parse(localStorage.getItem(key) ?? '[]'); } catch { return []; }
  };
  return {
    all: read,
    clear: () => localStorage.removeItem(key),
    get: (path: string) => read().find(([p]) => p === path)?.[1],
    /** Null forgets the file. */
    set(path: string, value: T | null) {
      const list = read().filter(([p]) => p !== path);
      if (value !== null) list.unshift([path, value]);
      localStorage.setItem(key, JSON.stringify(list.slice(0, KEEP)));
    },
  };
}
