export const E164_REGEX = /^\+[1-9][0-9]{6,14}$/;

export function normalizePhoneClient(raw: string): string {
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return '';
  return cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
}

export function isValidE164(raw: string): boolean {
  return E164_REGEX.test(normalizePhoneClient(raw));
}

export function formatShortTime(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatRemainingWindow(expiresAt?: string | null): string {
  if (!expiresAt) return 'No inbound message yet';
  const diffMs = Date.parse(expiresAt) - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return '24h window closed';
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
  if (hours > 0) return `${hours}h ${minutes}m left`;
  return `${minutes}m left`;
}

export function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export interface ParsedCsvContact {
  name: string;
  phone: string;
  notes?: string;
}

/**
 * Lightweight RFC-4180 aware CSV parser for contact imports.
 * Recognizes headers like name/full_name, phone/phone_number/whatsapp, notes.
 */
export function parseContactsCsv(content: string): {
  rows: ParsedCsvContact[];
  error?: string;
} {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    const next = normalized[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) {
        lines.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) {
    lines.push(row);
  }

  if (lines.length === 0) {
    return { rows: [], error: 'The selected CSV file is empty.' };
  }

  const firstRowLower = lines[0].map((h) => h.toLowerCase().trim());
  const hasHeader = firstRowLower.some((h) =>
    ['name', 'full name', 'full_name', 'contact', 'phone', 'phone_number', 'phone number', 'whatsapp', 'mobile'].includes(h),
  );

  let nameIdx = 0;
  let phoneIdx = 1;
  let notesIdx = 2;
  let startIdx = 0;

  if (hasHeader) {
    startIdx = 1;
    nameIdx = firstRowLower.findIndex((h) =>
      ['name', 'full name', 'full_name', 'contact', 'contact name'].includes(h),
    );
    phoneIdx = firstRowLower.findIndex((h) =>
      ['phone', 'phone_number', 'phone number', 'whatsapp', 'mobile', 'number'].includes(h),
    );
    notesIdx = firstRowLower.findIndex((h) => ['notes', 'note', 'comment'].includes(h));

    if (nameIdx === -1 || phoneIdx === -1) {
      return {
        rows: [],
        error: 'CSV header must include a "name" column and a "phone" column.',
      };
    }
  }

  const rows: ParsedCsvContact[] = [];
  for (let i = startIdx; i < lines.length; i++) {
    const r = lines[i];
    const name = (r[nameIdx] || '').trim();
    const phone = (r[phoneIdx] || '').trim();
    const notes = notesIdx >= 0 ? (r[notesIdx] || '').trim() : '';
    if (!name && !phone) continue;
    rows.push({
      name,
      phone: normalizePhoneClient(phone),
      notes: notes || undefined,
    });
  }

  if (rows.length === 0) {
    return { rows: [], error: 'No contact rows found in the CSV file.' };
  }
  return { rows };
}

export function normalizeAccountStatus(status?: string | null):
  | 'not_connected'
  | 'configuration_required'
  | 'authorizing'
  | 'waiting_verification'
  | 'registration_pending'
  | 'webhook_pending'
  | 'connected'
  | 'failed'
  | 'disconnected' {
  switch ((status || '').trim().toLowerCase()) {
    case 'connected':
      return 'connected';
    case 'configuration_required':
    case 'configuration required':
    case 'not_configured':
      return 'configuration_required';
    case 'authorizing':
      return 'authorizing';
    case 'waiting_verification':
    case 'waiting for phone verification':
      return 'waiting_verification';
    case 'registration_pending':
    case 'registration pending':
    case 'pending':
    case 'pending_registration':
      return 'registration_pending';
    case 'webhook_pending':
    case 'webhook setup pending':
      return 'webhook_pending';
    case 'failed':
    case 'connection failed':
    case 'error':
      return 'failed';
    case 'disconnected':
    case 'not_connected':
    case 'not connected':
      return 'not_connected';
    default:
      return 'not_connected';
  }
}

export function statusLabel(status: string): string {
  switch ((status || '').trim().toLowerCase()) {
    case 'connected':
      return 'Connected';
    case 'configuration_required':
    case 'configuration required':
    case 'not_configured':
      return 'Configuration Required';
    case 'authorizing':
      return 'Authorization in Progress';
    case 'waiting_verification':
    case 'waiting for phone verification':
      return 'Waiting for Phone Verification';
    case 'registration_pending':
    case 'registration pending':
    case 'pending':
    case 'pending_registration':
      return 'Registration Pending';
    case 'webhook_pending':
    case 'webhook setup pending':
      return 'Webhook Setup Pending';
    case 'failed':
    case 'connection failed':
    case 'error':
      return 'Connection Failed';
    case 'not_connected':
    case 'not connected':
    case 'disconnected':
      return 'Not Connected';
    case 'accepted':
      return 'Accepted by Meta';
    case 'sent':
      return 'Sent';
    case 'delivered':
      return 'Delivered';
    case 'read':
      return 'Read';
    case 'received':
      return 'Received';
    default:
      return status;
  }
}
