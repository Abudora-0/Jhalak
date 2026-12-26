import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { highlight } from './highlight';

/** Safe HTML for a Markdown file. Scripts, forms and styles in it are dropped. */
export function render(text: string): string {
  const html = marked.parse(text.replace(/^---\n[\s\S]*?\n---\n/, ''), { async: false, gfm: true });
  const page = document.createElement('div');
  page.innerHTML = DOMPurify.sanitize(html, { FORBID_TAGS: ['style', 'form', 'iframe'], FORBID_ATTR: ['style'] });
  // Headings can be linked to, the way GitHub names them
  for (const heading of page.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    heading.id ||= heading.textContent!.trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replaceAll(' ', '-');
  }
  for (const block of page.querySelectorAll('pre > code[class*="language-"]')) {
    const coloured = highlight(block.textContent!, block.className.replace('language-', ''));
    if (coloured !== null) block.innerHTML = coloured;
  }
  return page.innerHTML;
}
