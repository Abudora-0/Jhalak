import type { Doc } from './native';

/** Lets a view hand over to another file, as the reader does for the next chapter. App fills it in. */
export const viewer: {
  show: (doc: Doc) => void;
  /** Set by a view that carries on after a file is deleted. True when it has dealt with it. */
  removed?: (path: string) => boolean;
} = { show: () => {} };
