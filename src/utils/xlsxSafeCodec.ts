import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export const MAX_XLSX_COMPRESSED_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_XLSX_DECOMPRESSED_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_XLSX_ENTRIES = 64;
export const MAX_XLSX_ROWS = 2500;
export const MAX_XLSX_COLS = 100;

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function decodeXmlEntities(raw: string): string {
  if (!raw.includes('&')) return raw;
  return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (full, entity) => {
    switch (entity) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default:
        if (entity.startsWith('#x')) {
          const code = Number.parseInt(entity.slice(2), 16);
          return Number.isFinite(code) && code > 0 && code <= 0x10ffff
            ? String.fromCodePoint(code)
            : full;
        }
        if (entity.startsWith('#')) {
          const code = Number.parseInt(entity.slice(1), 10);
          return Number.isFinite(code) && code > 0 && code <= 0x10ffff
            ? String.fromCodePoint(code)
            : full;
        }
        return full;
    }
  });
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getAttr(tagBody: string, attrName: string): string | null {
  const re = new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = re.exec(tagBody);
  if (!match) return null;
  return decodeXmlEntities(match[1] ?? match[2] ?? '');
}

function colLettersToIndex(letters: string): number {
  let index = 0;
  for (let i = 0; i < letters.length; i++) {
    const code = letters.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      index = index * 26 + (code - 64);
    } else if (code >= 97 && code <= 122) {
      index = index * 26 + (code - 96);
    }
  }
  return index - 1;
}

function indexToColLetters(colIdx: number): string {
  let n = colIdx + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function parseCellRef(ref: string): { row: number; col: number } | null {
  let splitAt = 0;
  while (splitAt < ref.length && ((ref[splitAt] >= 'A' && ref[splitAt] <= 'Z') || (ref[splitAt] >= 'a' && ref[splitAt] <= 'z'))) {
    splitAt++;
  }
  if (splitAt === 0 || splitAt >= ref.length) return null;
  const colPart = ref.slice(0, splitAt);
  const rowNum = Number.parseInt(ref.slice(splitAt), 10);
  const colIdx = colLettersToIndex(colPart);
  if (!Number.isFinite(rowNum) || rowNum < 1 || colIdx < 0 || colIdx >= MAX_XLSX_COLS) {
    return null;
  }
  return { row: rowNum - 1, col: colIdx };
}

function extractConcatTextTags(fragment: string): string {
  let result = '';
  let cursor = 0;
  while (cursor < fragment.length) {
    const openIdx = fragment.indexOf('<t', cursor);
    if (openIdx === -1) break;
    const nextChar = fragment[openIdx + 2];
    if (nextChar !== '>' && nextChar !== ' ' && nextChar !== '\t' && nextChar !== '\r' && nextChar !== '\n') {
      cursor = openIdx + 2;
      continue;
    }
    const tagEnd = fragment.indexOf('>', openIdx);
    if (tagEnd === -1) break;
    if (fragment[tagEnd - 1] === '/') {
      cursor = tagEnd + 1;
      continue;
    }
    const closeIdx = fragment.indexOf('</t>', tagEnd + 1);
    if (closeIdx === -1) break;
    result += decodeXmlEntities(fragment.slice(tagEnd + 1, closeIdx));
    cursor = closeIdx + 4;
  }
  return result;
}

function extractFirstTagText(fragment: string, tagName: string): string {
  const openToken = `<${tagName}`;
  const closeToken = `</${tagName}>`;
  let cursor = 0;
  while (cursor < fragment.length) {
    const openIdx = fragment.indexOf(openToken, cursor);
    if (openIdx === -1) return '';
    const nextChar = fragment[openIdx + openToken.length];
    if (nextChar !== '>' && nextChar !== ' ' && nextChar !== '\t' && nextChar !== '\r' && nextChar !== '\n') {
      cursor = openIdx + openToken.length;
      continue;
    }
    const tagEnd = fragment.indexOf('>', openIdx);
    if (tagEnd === -1) return '';
    if (fragment[tagEnd - 1] === '/') return '';
    const closeIdx = fragment.indexOf(closeToken, tagEnd + 1);
    if (closeIdx === -1) return '';
    return decodeXmlEntities(fragment.slice(tagEnd + 1, closeIdx));
  }
  return '';
}

function parseSharedStringsXml(xml: string): string[] {
  const strings: string[] = [];
  let cursor = 0;
  while (cursor < xml.length) {
    const siStart = xml.indexOf('<si', cursor);
    if (siStart === -1) break;
    const nextChar = xml[siStart + 3];
    if (nextChar !== '>' && nextChar !== ' ' && nextChar !== '\t') {
      cursor = siStart + 3;
      continue;
    }
    const tagEnd = xml.indexOf('>', siStart);
    if (tagEnd === -1) break;
    const siEnd = xml.indexOf('</si>', tagEnd + 1);
    if (siEnd === -1) break;
    const inner = xml.slice(tagEnd + 1, siEnd);
    strings.push(extractConcatTextTags(inner));
    cursor = siEnd + 5;
  }
  return strings;
}

function resolveFirstSheetPath(entries: Map<string, Uint8Array>): string | null {
  const workbookBytes = entries.get('xl/workbook.xml');
  const relsBytes = entries.get('xl/_rels/workbook.xml.rels');

  if (workbookBytes && relsBytes) {
    const wbXml = strFromU8(workbookBytes);
    const relsXml = strFromU8(relsBytes);

    const relTargets = new Map<string, string>();
    let relCursor = 0;
    while (relCursor < relsXml.length) {
      const idx = relsXml.indexOf('<Relationship', relCursor);
      if (idx === -1) break;
      const end = relsXml.indexOf('>', idx);
      if (end === -1) break;
      const tag = relsXml.slice(idx, end + 1);
      const id = getAttr(tag, 'Id');
      const target = getAttr(tag, 'Target');
      if (id && target) {
        const normalized = target.startsWith('/') ? target.slice(1) : target.startsWith('xl/') ? target : `xl/${target}`;
        relTargets.set(id, normalized);
      }
      relCursor = end + 1;
    }

    const sheetIdx = wbXml.indexOf('<sheet');
    if (sheetIdx !== -1) {
      const sheetEnd = wbXml.indexOf('>', sheetIdx);
      if (sheetEnd !== -1) {
        const sheetTag = wbXml.slice(sheetIdx, sheetEnd + 1);
        const rId = getAttr(sheetTag, 'r:id') ?? getAttr(sheetTag, 'id');
        if (rId && relTargets.has(rId)) {
          const path = relTargets.get(rId)!;
          if (entries.has(path)) return path;
        }
      }
    }
  }

  if (entries.has('xl/worksheets/sheet1.xml')) {
    return 'xl/worksheets/sheet1.xml';
  }
  for (const key of entries.keys()) {
    if (key.startsWith('xl/worksheets/') && key.endsWith('.xml')) {
      return key;
    }
  }
  return null;
}

function parseWorksheetXml(sheetXml: string, sharedStrings: string[]): unknown[][] {
  const rowMap = new Map<number, unknown[]>();
  let maxRowSeen = -1;
  let cursor = 0;

  while (cursor < sheetXml.length) {
    const rowStart = sheetXml.indexOf('<row', cursor);
    if (rowStart === -1) break;
    const nextChar = sheetXml[rowStart + 4];
    if (nextChar !== '>' && nextChar !== ' ' && nextChar !== '\t') {
      cursor = rowStart + 4;
      continue;
    }
    const rowTagEnd = sheetXml.indexOf('>', rowStart);
    if (rowTagEnd === -1) break;
    if (sheetXml[rowTagEnd - 1] === '/') {
      cursor = rowTagEnd + 1;
      continue;
    }
    const rowClose = sheetXml.indexOf('</row>', rowTagEnd + 1);
    if (rowClose === -1) break;

    const rowHeader = sheetXml.slice(rowStart, rowTagEnd + 1);
    const explicitRowIdxAttr = getAttr(rowHeader, 'r');
    const parsedExplicitRow = explicitRowIdxAttr ? Number.parseInt(explicitRowIdxAttr, 10) - 1 : -1;
    let currentRowIdx = parsedExplicitRow >= 0 ? parsedExplicitRow : maxRowSeen + 1;
    if (currentRowIdx >= MAX_XLSX_ROWS) {
      throw new Error(`Spreadsheet exceeds maximum allowed limit of ${MAX_XLSX_ROWS} rows.`);
    }
    maxRowSeen = Math.max(maxRowSeen, currentRowIdx);

    const rowBody = sheetXml.slice(rowTagEnd + 1, rowClose);
    const cells: unknown[] = rowMap.get(currentRowIdx) ?? [];
    let nextSequentialCol = 0;
    let cellCursor = 0;

    while (cellCursor < rowBody.length) {
      const cStart = rowBody.indexOf('<c', cellCursor);
      if (cStart === -1) break;
      const cNext = rowBody[cStart + 2];
      if (cNext !== '>' && cNext !== ' ' && cNext !== '\t') {
        cellCursor = cStart + 2;
        continue;
      }
      const cTagEnd = rowBody.indexOf('>', cStart);
      if (cTagEnd === -1) break;
      const cTagHeader = rowBody.slice(cStart, cTagEnd + 1);
      const isSelfClosing = rowBody[cTagEnd - 1] === '/';
      let cBody = '';
      if (isSelfClosing) {
        cellCursor = cTagEnd + 1;
      } else {
        const cClose = rowBody.indexOf('</c>', cTagEnd + 1);
        if (cClose === -1) break;
        cBody = rowBody.slice(cTagEnd + 1, cClose);
        cellCursor = cClose + 4;
      }

      const refAttr = getAttr(cTagHeader, 'r');
      let colIdx = nextSequentialCol;
      if (refAttr) {
        const parsedRef = parseCellRef(refAttr);
        if (parsedRef) {
          colIdx = parsedRef.col;
          currentRowIdx = parsedRef.row;
          if (currentRowIdx >= MAX_XLSX_ROWS) {
            throw new Error(`Spreadsheet exceeds maximum allowed limit of ${MAX_XLSX_ROWS} rows.`);
          }
        }
      }
      if (colIdx >= MAX_XLSX_COLS) continue;
      nextSequentialCol = colIdx + 1;

      const cellType = getAttr(cTagHeader, 't') ?? 'n';
      let value: unknown = '';

      if (cellType === 'inlineStr') {
        value = extractConcatTextTags(cBody);
      } else if (cellType === 's') {
        const vText = extractFirstTagText(cBody, 'v').trim();
        const ssIdx = Number.parseInt(vText, 10);
        value = Number.isFinite(ssIdx) && ssIdx >= 0 && ssIdx < sharedStrings.length
          ? sharedStrings[ssIdx]
          : '';
      } else if (cellType === 'str' || cellType === 'e') {
        value = extractFirstTagText(cBody, 'v');
      } else if (cellType === 'b') {
        const vText = extractFirstTagText(cBody, 'v').trim();
        value = vText === '1' || vText.toLowerCase() === 'true';
      } else {
        const vText = extractFirstTagText(cBody, 'v').trim();
        if (vText !== '') {
          const num = Number(vText);
          value = Number.isFinite(num) ? num : vText;
        }
      }

      while (cells.length <= colIdx) {
        cells.push('');
      }
      cells[colIdx] = value;
      rowMap.set(currentRowIdx, cells);
    }

    cursor = rowClose + 6;
  }

  const output: unknown[][] = [];
  const sortedRowIndices = Array.from(rowMap.keys()).sort((a, b) => a - b);
  for (const rowIdx of sortedRowIndices) {
    const row = rowMap.get(rowIdx);
    if (!row) continue;
    const hasValue = row.some(cell => String(cell ?? '').trim() !== '');
    if (hasValue) {
      output.push(row);
    }
  }
  return output;
}

/**
 * Safely decodes an .xlsx OOXML archive using fflate with strict size, entry-count,
 * and prototype-pollution defenses. Rejects legacy binary .xls files cleanly.
 */
export function readXlsxTo2DArray(bytes: Uint8Array): unknown[][] {
  if (bytes.byteLength === 0) return [];
  if (bytes.byteLength > MAX_XLSX_COMPRESSED_BYTES) {
    throw new Error('Spreadsheet file is too large. Maximum allowed size is 5 MB.');
  }

  // Detect legacy OLE2 binary .xls header (D0 CF 11 E0 A1 B1 1A E1)
  if (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0
  ) {
    throw new Error(
      'Legacy binary .xls files are blocked for security. Please save as .xlsx or .csv and upload again.'
    );
  }

  // Must start with ZIP local file signature (PK\x03\x04)
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error('Invalid .xlsx archive format. Please upload a valid .xlsx or .csv file.');
  }

  let totalEstimatedBytes = 0;
  let entryCount = 0;

  const unzipped = unzipSync(bytes, {
    filter(file) {
      entryCount++;
      if (entryCount > MAX_XLSX_ENTRIES) {
        throw new Error('Spreadsheet archive contains too many entries.');
      }
      totalEstimatedBytes += file.originalSize;
      if (totalEstimatedBytes > MAX_XLSX_DECOMPRESSED_BYTES) {
        throw new Error('Spreadsheet archive exceeds safe decompressed size limit.');
      }
      const lower = file.name.toLowerCase();
      return (
        lower === 'xl/workbook.xml' ||
        lower === 'xl/_rels/workbook.xml.rels' ||
        lower === 'xl/sharedstrings.xml' ||
        (lower.startsWith('xl/worksheets/') && lower.endsWith('.xml'))
      );
    },
  });

  const entries = new Map<string, Uint8Array>();
  let totalActualBytes = 0;
  for (const [name, data] of Object.entries(unzipped)) {
    if (UNSAFE_KEYS.has(name) || name.includes('..')) continue;
    totalActualBytes += data.byteLength;
    if (totalActualBytes > MAX_XLSX_DECOMPRESSED_BYTES) {
      throw new Error('Spreadsheet archive exceeds safe decompressed size limit.');
    }
    entries.set(name, data);
  }

  const sheetPath = resolveFirstSheetPath(entries);
  if (!sheetPath) return [];

  const ssBytes = entries.get('xl/sharedStrings.xml');
  const sharedStrings = ssBytes ? parseSharedStringsXml(strFromU8(ssBytes)) : [];
  const sheetXml = strFromU8(entries.get(sheetPath)!);

  return parseWorksheetXml(sheetXml, sharedStrings);
}

/**
 * Generates a clean, standards-compliant OOXML .xlsx buffer without formulas or legacy xlsx deps.
 */
export function write2DArrayToXlsx(sheetName: string, rows: unknown[][]): Uint8Array {
  const safeSheetTitle = (sheetName || 'Sheet1')
    .replace(/[\\/?*[\]:]/g, ' ')
    .trim()
    .slice(0, 31) || 'Sheet1';

  const rowXmlParts: string[] = [];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const cellXmlParts: string[] = [];
    for (let c = 0; c < row.length; c++) {
      const cellRef = `${indexToColLetters(c)}${r + 1}`;
      const raw = row[c];
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        cellXmlParts.push(`<c r="${cellRef}" t="n"><v>${raw}</v></c>`);
      } else if (typeof raw === 'boolean') {
        cellXmlParts.push(`<c r="${cellRef}" t="b"><v>${raw ? 1 : 0}</v></c>`);
      } else {
        const text = raw === null || raw === undefined ? '' : String(raw);
        cellXmlParts.push(
          `<c r="${cellRef}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`
        );
      }
    }
    rowXmlParts.push(`<row r="${r + 1}">${cellXmlParts.join('')}</row>`);
  }

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '</Types>';

  const rootRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets><sheet name="${escapeXml(safeSheetTitle)}" sheetId="1" r:id="rId1"/></sheets>` +
    '</workbook>';

  const workbookRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '</Relationships>';

  const worksheetXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<sheetData>${rowXmlParts.join('')}</sheetData>` +
    '</worksheet>';

  return zipSync({
    '[Content_Types].xml': strToU8(contentTypesXml),
    '_rels/.rels': strToU8(rootRelsXml),
    'xl/workbook.xml': strToU8(workbookXml),
    'xl/_rels/workbook.xml.rels': strToU8(workbookRelsXml),
    'xl/worksheets/sheet1.xml': strToU8(worksheetXml),
  });
}
