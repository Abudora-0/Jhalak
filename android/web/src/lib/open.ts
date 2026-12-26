import type { Doc } from './native';

/** Lets a view hand over to another file, as the reader does for the next chapter. App fills it in. */
export const viewer: { show: (doc: Doc) => void } = { show: () => {} };
