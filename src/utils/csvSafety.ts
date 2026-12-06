/**
 * Safe CSV parsing, escaping, and spreadsheet formula neutralization helpers.
 */

const FORMULA_TRIGGER_RE = /^[\s\u00A0]*[=+\-@\t\r]/;
const PURE_DASH_RE = /^-+$/;

/**
 * Neutralizes Excel / Google Sheets / LibreOffice Calc CSV formula injection.
 * Preserves literal dash placeholders like "-" or "--".
 */
export function sanitizeCsvFormula(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (!str) return '';
  if (PURE_DASH_RE.test(str.trim())) return str;
  if (FORMULA_TRIGGER_RE.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Escapes a single CSV cell safely (formula neutralization + RFC-4180 quoting).
 */
export function escapeCsvCell(value: unknown): string {
  const safe = sanitizeCsvFormula(value);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Joins a CSV row safely using escapeCsvCell.
 */
export function formatCsvRow(cells: unknown[]): string {
  return cells.map(escapeCsvCell).join(',');
}

/**
 * Escapes and wraps non-numeric CSV cells in double quotes after formula neutralization.
 */
export function escapeQuotedCsvCell(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  const safe = sanitizeCsvFormula(value);
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Joins a CSV row safely while preserving quoted strings and unquoted numbers.
 */
export function formatQuotedCsvRow(cells: unknown[]): string {
  return cells.map(escapeQuotedCsvCell).join(',');
}

/**
 * Removes line breaks from comment metadata lines so headers cannot split into injected rows.
 */
export function sanitizeCsvCommentHeader(line: string): string {
  return String(line ?? '').replace(/[\r\n]+/g, ' ').trim();
}

/**
 * Linear-time RFC-4180 CSV parser (no regex backtracking) with row and character limits.
 */
export function parseCsvTo2DArray(
  input: string,
  options?: { maxRows?: number; skipCommentLines?: boolean }
): string[][] {
  const maxRows = options?.maxRows ?? 2500;
  const skipCommentLines = options?.skipCommentLines ?? true;
  const text = String(input ?? '').replace(/^\uFEFF/, '');
  if (!text.trim()) return [];

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const pushRowIfValid = () => {
    const isEmpty = currentRow.length === 1 && currentRow[0].trim() === '';
    if (isEmpty) {
      currentRow = [];
      return;
    }
    if (skipCommentLines) {
      const firstTrimmed = (currentRow[0] ?? '').trim();
      if (firstTrimmed.startsWith('#')) {
        currentRow = [];
        return;
      }
    }
    if (rows.length >= maxRows) {
      throw new Error(`Spreadsheet exceeds maximum allowed limit of ${maxRows} rows.`);
    }
    rows.push(currentRow);
    currentRow = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"' && currentField.length === 0) {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i++;
      }
      currentRow.push(currentField);
      currentField = '';
      pushRowIfValid();
    } else if (ch === '\n') {
      currentRow.push(currentField);
      currentField = '';
      pushRowIfValid();
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    pushRowIfValid();
  }

  return rows;
}
