import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/common';
import { Marked } from 'marked';

const marked = new Marked({ gfm: true });

const slug = (text: string) => text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '').replace(/\s/g, '-');

/** Markdown as safe HTML. Pictures beside the file load through /rel/. */
export function render(source: string, docId: string): DocumentFragment {
  const front = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(source);
  const body = front ? '```yaml\n' + front[1] + '\n```\n' + source.slice(front[0].length) : source;
  const page = DOMPurify.sanitize(marked.parse(body, { async: false }), {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: ['style', 'form', 'button', 'select', 'textarea', 'video', 'audio'],
    FORBID_ATTR: ['style', 'class', 'id', 'name', 'srcset'],
    ADD_ATTR: (name) => name === 'class', // highlight.js reads the language from it
  })!;

  for (const input of page.querySelectorAll('input')) {
    if (input.type !== 'checkbox') input.remove();
    else input.disabled = true;
  }
  const used = new Map<string, number>();
  for (const heading of page.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    const base = slug(heading.textContent ?? '');
    const n = used.get(base) ?? 0;
    used.set(base, n + 1);
    heading.id = n ? `${base}-${n}` : base;
    heading.setAttribute('dir', 'auto');
  }
  for (const block of page.querySelectorAll('p, li, td, th, blockquote')) block.setAttribute('dir', 'auto');
  for (const img of page.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? '';
    if (src.startsWith('data:')) continue;
    if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(src)) {
      const note = document.createElement('span');
      note.className = 'missing';
      note.textContent = `Online picture: ${img.alt || src}`;
      img.replaceWith(note);
    } else img.src = `/rel/${docId}/${src.replace(/^\.?\//, '')}`;
  }
  for (const code of page.querySelectorAll<HTMLElement>('pre code')) {
    const language = /language-(\S+)/.exec(code.className)?.[1];
    if (language && hljs.getLanguage(language)) code.innerHTML = hljs.highlight(code.textContent ?? '', { language }).value;
  }
  for (const table of page.querySelectorAll('table')) {
    const wide = document.createElement('div');
    wide.className = 'wide';
    table.replaceWith(wide);
    wide.append(table);
  }
  return page;
}
