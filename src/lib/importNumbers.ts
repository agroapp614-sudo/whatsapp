import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import type { ImportedRecipient } from '../types';

export interface InvalidImportRow {
  rowNumber: number;
  rawPhone: string;
  name?: string;
  reason: string;
}

export interface ParsedImportResult {
  fileName: string;
  totalRows: number;
  valid: ImportedRecipient[];
  duplicateCount: number;
  invalid: InvalidImportRow[];
  varColumns: string[];
}

export const DEFAULT_COUNTRY_CODES = [
  { code: '92', label: 'Pakistan (+92)' },
  { code: '1', label: 'US / Canada (+1)' },
  { code: '44', label: 'UK (+44)' },
  { code: '971', label: 'UAE (+971)' },
  { code: '966', label: 'Saudi Arabia (+966)' },
  { code: '91', label: 'India (+91)' },
  { code: '49', label: 'Germany (+49)' },
];

const E164_REGEX = /^\+[1-9][0-9]{6,14}$/;

/**
 * Cleans and normalizes phone numbers into international E.164 format.
 * Examples:
 *  - "0300-1234567" -> "+923001234567" (Pakistan mobile auto-detected or using defaultCountryCode)
 *  - "00923001234567" -> "+923001234567"
 *  - "92 300 123 4567" -> "+923001234567"
 *  - "+1 (415) 555-0199" -> "+14155550199"
 */
export function normalizeSmartPhone(
  raw: string,
  defaultCountryCode = '92',
): { normalized: string | null; reason?: string } {
  const original = String(raw ?? '').trim();
  if (!original) {
    return { normalized: null, reason: 'Phone number is empty.' };
  }

  // Handle Excel scientific notation like 9.23001E+11 if accidentally formatted
  let cleaned = original;
  if (/^\d+(\.\d+)?[eE]\+\d+$/.test(cleaned)) {
    const asNum = Number(cleaned);
    if (Number.isFinite(asNum)) {
      cleaned = asNum.toFixed(0);
    }
  }

  cleaned = cleaned.replace(/[\s\-().]/g, '');

  if (/[a-zA-Z]/.test(cleaned)) {
    return { normalized: null, reason: 'Contains non-numeric characters.' };
  }

  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  } else if (cleaned.startsWith('+')) {
    cleaned = `+${cleaned.slice(1).replace(/\D/g, '')}`;
  } else if (/^03\d{9}$/.test(cleaned)) {
    // Pakistani mobile format: 03XXXXXXXXX -> +923XXXXXXXXX
    cleaned = `+92${cleaned.slice(1)}`;
  } else if (cleaned.startsWith('0') && defaultCountryCode) {
    cleaned = `+${defaultCountryCode.replace(/\D/g, '')}${cleaned.slice(1)}`;
  } else if (/^\d+$/.test(cleaned)) {
    cleaned = `+${cleaned}`;
  }

  if (!E164_REGEX.test(cleaned)) {
    const digits = cleaned.replace(/\D/g, '');
    if (digits.length < 7) {
      return { normalized: null, reason: `Too short (${digits.length} digits).` };
    }
    if (digits.length > 15) {
      return { normalized: null, reason: `Too long (${digits.length} digits; E.164 max is 15).` };
    }
    return { normalized: null, reason: 'Invalid international E.164 format.' };
  }

  return { normalized: cleaned };
}

function findColumnKey(headers: string[], candidates: string[]): string | null {
  for (const cand of candidates) {
    const exact = headers.find((h) => h.trim().toLowerCase() === cand);
    if (exact) return exact;
  }
  for (const cand of candidates) {
    const partial = headers.find((h) => h.trim().toLowerCase().includes(cand));
    if (partial) return partial;
  }
  return null;
}

export function processRawRows(
  rows: Array<Record<string, unknown>>,
  fileName: string,
  defaultCountryCode = '92',
): ParsedImportResult {
  if (!rows || rows.length === 0) {
    return {
      fileName,
      totalRows: 0,
      valid: [],
      duplicateCount: 0,
      invalid: [],
      varColumns: [],
    };
  }

  const headers = Array.from(
    new Set(rows.flatMap((row) => Object.keys(row || {}))),
  ).filter((h) => h.trim().length > 0);

  const phoneKey = findColumnKey(headers, [
    'phone',
    'phone_number',
    'phonenumber',
    'whatsapp',
    'mobile',
    'number',
    'tel',
    'contact_number',
  ]);

  if (!phoneKey) {
    throw new Error(
      `Could not find a phone number column in "${fileName}". Include a header named "phone", "mobile", "whatsapp", or "number".`,
    );
  }

  const nameKey = findColumnKey(headers, [
    'name',
    'full_name',
    'fullname',
    'contact_name',
    'customer',
  ]);

  const reserved = new Set<string>([phoneKey]);
  if (nameKey && nameKey !== phoneKey) reserved.add(nameKey);

  const varColumns = headers.filter((h) => !reserved.has(h));
  const seenPhones = new Set<string>();
  const valid: ImportedRecipient[] = [];
  const invalid: InvalidImportRow[] = [];
  let duplicateCount = 0;

  rows.forEach((row, index) => {
    const rawPhone = String(row?.[phoneKey] ?? '').trim();
    const rawName = nameKey && nameKey !== phoneKey ? String(row?.[nameKey] ?? '').trim() : '';

    // Skip completely blank trailing rows
    const allBlank = Object.values(row || {}).every((v) => String(v ?? '').trim() === '');
    if (allBlank) return;

    const { normalized, reason } = normalizeSmartPhone(rawPhone, defaultCountryCode);
    if (!normalized) {
      invalid.push({
        rowNumber: index + 2,
        rawPhone: rawPhone || '(empty)',
        name: rawName || undefined,
        reason: reason || 'Invalid phone number.',
      });
      return;
    }

    if (seenPhones.has(normalized)) {
      duplicateCount += 1;
      return;
    }
    seenPhones.add(normalized);

    const vars: Record<string, string> = {};
    for (const col of varColumns) {
      const val = String(row?.[col] ?? '').trim();
      if (val !== '') {
        vars[col] = val;
      }
    }

    valid.push({
      phone: normalized,
      name: rawName || undefined,
      vars,
    });
  });

  return {
    fileName,
    totalRows: valid.length + duplicateCount + invalid.length,
    valid,
    duplicateCount,
    invalid,
    varColumns,
  };
}

export async function readSpreadsheetRows(
  file: File,
): Promise<Array<Record<string, unknown>>> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.csv') || file.type === 'text/csv') {
    const text = await file.text();
    const parsed = Papa.parse<Record<string, unknown>>(text, {
      header: true,
      skipEmptyLines: 'greedy',
      transformHeader: (header) => header.replace(/^\uFEFF/, '').trim(),
    });
    if (parsed.errors.length > 0 && parsed.data.length === 0) {
      throw new Error(parsed.errors[0].message || 'Could not parse CSV file.');
    }
    return parsed.data;
  }

  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new Error('The uploaded Excel workbook has no sheets.');
    }
    const sheet = workbook.Sheets[firstSheetName];
    return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: '',
      raw: false,
    });
  }

  throw new Error('Unsupported file type. Upload a .csv, .xlsx, or .xls file.');
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<unknown>>,
): void {
  const csv = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ].join('\r\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
