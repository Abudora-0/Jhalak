import * as XLSX from 'xlsx';
import * as codepages from 'xlsx/dist/cpexcel.full.mjs';
import { extOf } from './format';
import { decode } from './text';

// Old .xls files write non English text in Windows code pages
XLSX.set_cptable(codepages);

export function readWorkbook(bytes: ArrayBuffer, name: string): XLSX.WorkBook {
  const ext = extOf(name);
  // Plain text: decoded here, and values stay exactly as written
  if (ext === 'csv' || ext === 'tsv') return XLSX.read(decode(bytes).text, { type: 'string', raw: true, FS: ext === 'tsv' ? '\t' : undefined });
  return XLSX.read(bytes, { type: 'array', cellStyles: true });
}

export interface Cell { address: string; text: string; number: boolean; rows: number; cols: number }
export interface Grid {
  columns: { index: number; name: string; width: number }[];
  rows: { index: number; cells: Cell[] }[];
  /** Rows of the sheet, of which only the first `rows.length` are built. */
  total: number;
  cut: boolean;
}

const MOST_COLUMNS = 100;

export function grid(sheet: XLSX.WorkSheet, limit: number): Grid {
  if (!sheet['!ref']) return { columns: [], rows: [], total: 0, cut: false };
  const range = XLSX.utils.decode_range(sheet['!ref']);
  const lastRow = Math.min(range.e.r, limit - 1);
  const lastColumn = Math.min(range.e.c, MOST_COLUMNS - 1);
  const hidden = (list: { hidden?: boolean }[] | undefined, i: number) => !!list?.[i]?.hidden;

  // Cells under a merged one are not drawn, the first one spans them
  const spans = new Map<string, { rows: number; cols: number }>();
  const covered = new Set<string>();
  for (const m of sheet['!merges'] ?? []) {
    const last = { r: Math.min(m.e.r, lastRow), c: Math.min(m.e.c, lastColumn) };
    if (m.s.r > lastRow || m.s.c > lastColumn) continue;
    let rows = 0;
    let cols = 0;
    for (let r = m.s.r; r <= last.r; r++) if (!hidden(sheet['!rows'], r)) rows++;
    for (let c = m.s.c; c <= last.c; c++) if (!hidden(sheet['!cols'], c)) cols++;
    spans.set(`${m.s.r}:${m.s.c}`, { rows, cols });
    for (let r = m.s.r; r <= last.r; r++) for (let c = m.s.c; c <= last.c; c++) if (r !== m.s.r || c !== m.s.c) covered.add(`${r}:${c}`);
  }

  const columns: Grid['columns'] = [];
  for (let c = 0; c <= lastColumn; c++) {
    if (hidden(sheet['!cols'], c)) continue;
    let width = sheet['!cols']?.[c]?.wpx;
    if (!width) {
      let longest = 0;
      for (let r = 0; r <= Math.min(lastRow, 60); r++) longest = Math.max(longest, String(sheet[XLSX.utils.encode_cell({ r, c })]?.w ?? sheet[XLSX.utils.encode_cell({ r, c })]?.v ?? '').length);
      width = Math.min(260, Math.max(64, longest * 8 + 16));
    }
    columns.push({ index: c, name: XLSX.utils.encode_col(c), width: Math.round(width) });
  }

  const rows: Grid['rows'] = [];
  for (let r = 0; r <= lastRow; r++) {
    if (hidden(sheet['!rows'], r)) continue;
    const cells: Cell[] = [];
    for (const { index: c } of columns) {
      const key = `${r}:${c}`;
      if (covered.has(key)) continue;
      const address = XLSX.utils.encode_cell({ r, c });
      const cell: XLSX.CellObject | undefined = sheet[address];
      const text = !cell || cell.t === 'z' ? '' : (cell.w ?? XLSX.utils.format_cell(cell));
      cells.push({ address, text, number: cell?.t === 'n', ...(spans.get(key) ?? { rows: 1, cols: 1 }) });
    }
    rows.push({ index: r, cells });
  }
  return { columns, rows, total: range.e.r + 1, cut: range.e.c > lastColumn };
}
