export interface Cell { t: string; n?: boolean; b?: boolean; bg?: string; fg?: string }
export interface Sheet { name: string; rows: (Cell | null)[][]; merges: [number, number, number, number][]; cut: boolean }

/** Splits CSV or TSV text. Quoted fields may hold the separator, quotes and line breaks. */
export function parseTable(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !field) quoted = true;
    else if (c === separator) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

/** Some countries write CSV with semicolons, because the comma marks decimals. */
export function separatorOf(text: string): string {
  const first = text.slice(0, text.indexOf('\n') >>> 0).replace(/"[^"]*"/g, '');
  const count = (c: string) => first.split(c).length;
  return [',', ';', '\t'].reduce((best, c) => (count(c) > count(best) ? c : best));
}

export function tableSheet(text: string, tabs: boolean): Sheet {
  const rows = parseTable(text, tabs ? '\t' : separatorOf(text));
  return {
    name: '',
    rows: rows.slice(0, 5000).map((r) => r.slice(0, 200).map((t) => (t ? { t, n: /^-?[\d,]*\.?\d+%?$/.test(t) } : null))),
    merges: [],
    cut: rows.length > 5000,
  };
}

/** A, B, ... Z, AA, as Excel names its columns. */
export function columnName(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}
