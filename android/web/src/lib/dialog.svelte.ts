export interface Choice { label: string; value: string; look?: 'main' | 'danger' }
export interface Ask {
  title: string;
  body?: string;
  choices: Choice[];
  /** A field whose text is returned instead of the choice. */
  field?: { type: 'text' | 'password'; numbers?: boolean };
}

export const dialog = $state<{ ask: Ask | null }>({ ask: null });
let done: (value: string | null) => void = () => {};

/** Resolves with the chosen value, or null when dismissed. */
export function ask(question: Ask): Promise<string | null> {
  done(null);
  dialog.ask = question;
  return new Promise((resolve) => (done = resolve));
}

export function answer(value: string | null) {
  const resolve = done;
  done = () => {};
  dialog.ask = null;
  resolve(value);
}

export const toast = $state({ text: '', bad: false });
let timer = 0;

export function say(text: string, bad = false) {
  toast.text = text;
  toast.bad = bad;
  clearTimeout(timer);
  timer = window.setTimeout(() => (toast.text = ''), bad ? 6000 : 3000);
}
