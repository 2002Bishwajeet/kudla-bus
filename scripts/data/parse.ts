// Parsers for the raw snapshots in data/raw/ (docs/SPEC.md → Data pipeline → Merge rules 2–3).

export interface WikiRoute {
  number: string;
  start: string;
  end: string;
  oldNumber?: string;
  headwayText: string;
  headwayMin?: number;
  via: string[];
}

export interface CsvRoute {
  id: string;
  busNumber: string;
  description: string;
  stops: string[];
}

/** Bus numbers are compared without spaces: the CSV has "31 B". */
export const cleanNumber = (n: string) => n.replace(/\s+/g, '').toUpperCase();

/** "Every 15 mins" → 15, "Every 2 hour" → 120, "Half an hour" → 30; undefined for "Irregular" or a list of times. */
export function parseHeadway(text: string): number | undefined {
  if (/half an hour/i.test(text)) return 30;
  const m = /every\s+(\d+)?\s*(min|hour|hr)/i.exec(text);
  if (!m) return undefined;
  const n = Number(m[1] ?? 1);
  return /^min/i.test(m[2]) ? n : n * 60;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export const decodeEntities = (html: string) =>
  html.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e: string) =>
    e[0] === '#' ? String.fromCodePoint(parseInt(e.slice(e[1] === 'x' ? 2 : 1), e[1] === 'x' ? 16 : 10)) : (ENTITIES[e] ?? all),
  );

function cellText(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

const COLUMNS = { number: /route no/i, start: /source/i, end: /destination/i, old: /old/i, frequency: /frequency/i, via: /^route$/i };

/** Rows of the "wikitable" route table, with rowspan cells carried down to the rows they cover. */
export function parseWikipedia(html: string): WikiRoute[] {
  const table = /<table[^>]*class="[^"]*wikitable[\s\S]*?<\/table>/i.exec(html)?.[0];
  if (!table) throw new Error('Wikipedia snapshot has no wikitable route table');

  const rows: string[][] = [];
  const carry: { text: string; left: number }[] = [];
  let header: string[] | undefined;
  for (const [, tr] of table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = Array.from(tr.matchAll(/<(td|th)([^>]*)>([\s\S]*?)<\/\1>/gi));
    if (cells.every((c) => c[1].toLowerCase() === 'th')) {
      header ??= cells.map((c) => cellText(c[3]));
      continue;
    }
    const row: string[] = [];
    let col = 0;
    const fillCarried = () => {
      while (carry[col]?.left > 0) {
        row.push(carry[col].text);
        carry[col].left--;
        col++;
      }
    };
    for (const [, , attrs, inner] of cells) {
      fillCarried();
      const text = cellText(inner);
      const span = Number(/rowspan="(\d+)"/i.exec(attrs)?.[1] ?? 1);
      carry[col] = { text, left: span - 1 };
      row.push(text);
      col++;
    }
    fillCarried();
    rows.push(row);
  }

  const index = Object.fromEntries(
    Object.entries(COLUMNS).map(([key, re]) => {
      const i = header?.findIndex((h) => re.test(h)) ?? -1;
      if (i < 0) throw new Error(`Wikipedia route table has no "${key}" column (header: ${header?.join(' | ')})`);
      return [key, i];
    }),
  ) as Record<keyof typeof COLUMNS, number>;

  return rows.map((r) => {
    const headwayText = r[index.frequency] ?? '';
    const headwayMin = parseHeadway(headwayText);
    const oldNumber = r[index.old] ? cleanNumber(r[index.old]) : undefined;
    return {
      number: cleanNumber(r[index.number] ?? ''),
      start: r[index.start] ?? '',
      end: r[index.end] ?? '',
      ...(oldNumber ? { oldNumber } : {}),
      headwayText,
      ...(headwayMin ? { headwayMin } : {}),
      via: (r[index.via] ?? '')
        .split(',')
        .map((v) => v.split('/')[0].trim())
        .filter(Boolean),
    };
  });
}

const CSV_HEADER = 'id,busNumber,description,stops';

/** The route CSV: `id,busNumber,description,stops` with stops separated by ";" and no quoting. */
export function parseCsv(text: string): CsvRoute[] {
  const [head, ...lines] = text.split(/\r?\n/);
  if (head.trim() !== CSV_HEADER) throw new Error(`CSV header is "${head}", expected "${CSV_HEADER}"`);
  return lines
    .filter((l) => l.trim())
    .map((line) => {
      const f = line.split(',');
      if (f.length < 4) throw new Error(`CSV row has ${f.length} fields: ${line}`);
      return {
        id: f[0].trim(),
        busNumber: cleanNumber(f[1]),
        description: f.slice(2, -1).join(',').trim(),
        stops: f[f.length - 1]
          .split(';')
          .map((s) => s.trim())
          .filter(Boolean),
      };
    });
}
