import hljs from 'highlight.js/lib/common';
import dart from 'highlight.js/lib/languages/dart';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import dos from 'highlight.js/lib/languages/dos';
import powershell from 'highlight.js/lib/languages/powershell';

Object.entries({ dart, dockerfile, dos, powershell }).forEach(([name, language]) => hljs.registerLanguage(name, language));

// Only the extensions the highlighter does not know by itself
const names: Record<string, string> = {
  svelte: 'xml', vue: 'xml', htm: 'xml', jsonc: 'json', cfg: 'ini', conf: 'ini', env: 'ini', properties: 'ini',
  '.env': 'ini', '.editorconfig': 'ini', psm1: 'powershell', gradle: 'java', cc: 'cpp', hpp: 'cpp', mts: 'typescript',
};

/** Past this, colouring would take longer than reading is worth. */
const LIMIT = 300_000;

/** HTML with colours, or null to show the text as it is. The highlighter escapes the text. */
export function highlight(code: string, type: string): string | null {
  const language = names[type] ?? type;
  if (code.length > LIMIT || !hljs.getLanguage(language)) return null;
  return hljs.highlight(code, { language, ignoreIllegals: true }).value;
}
