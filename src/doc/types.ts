import { extOf, nameOf } from '../lib/file.ts';

export type DocType = 'word' | 'oldWord' | 'sheet' | 'table' | 'markdown' | 'code';

const types: Record<string, DocType> = {
  docx: 'word', docm: 'word', doc: 'oldWord',
  xlsx: 'sheet', xls: 'sheet', xlsm: 'sheet', xlsb: 'sheet', ods: 'sheet',
  csv: 'table', tsv: 'table',
  md: 'markdown', markdown: 'markdown',
};

export const docType = (path: string): DocType => types[extOf(path)] ?? 'code';
/** Read on white like paper. The rest looks like a code editor. */
export const isPaper = (path: string) => docType(path) !== 'code';

/** The key the highlighter knows the file by. A Dockerfile has no extension. */
export const codeType = (path: string) => (nameOf(path).includes('.') ? extOf(path) : nameOf(path).toLowerCase());
