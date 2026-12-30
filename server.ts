import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_GRAPH_API_VERSION,
  EMBEDDED_SIGNUP_VERSION,
  GRAPH_API_VERSION_REGEX,
  NUMERIC_META_ID_REGEX,
  REQUIRED_WEBHOOK_FIELDS,
  readMetaEnvConfig,
  resolveGraphApiVersion,
  resolveMetaGraphBase,
} from './meta-config.ts';
import type { PublicMetaConfigOverride } from './meta-config.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const CUSTOMER_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;
const SIGNUP_STATE_TTL_MS = 15 * 60 * 1000;

// ---------------------------------------------------------------------------
// Firebase Config Reader (public client metadata only; never modifies config)
// ---------------------------------------------------------------------------
interface FirebaseClientMeta {
  projectId: string;
  firestoreDatabaseId: string;
  configured: boolean;
}

function readFirebaseClientMeta(): FirebaseClientMeta {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      return {
        projectId: typeof parsed.projectId === 'string' ? parsed.projectId : '',
        firestoreDatabaseId:
          typeof parsed.firestoreDatabaseId === 'string' ? parsed.firestoreDatabaseId : '',
        configured: Boolean(parsed.projectId && parsed.firestoreDatabaseId),
      };
    }
  } catch {
    // Do not expose filesystem details on error.
  }
  return { projectId: '', firestoreDatabaseId: '', configured: false };
}

// ---------------------------------------------------------------------------
// Encrypted In-Memory Token Vault (NEVER written to plaintext JSON files)
// ---------------------------------------------------------------------------
const tokenKeyBuffer = (() => {
  const envKey = process.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (envKey) {
    return crypto.createHash('sha256').update(envKey).digest();
  }
  return crypto.randomBytes(32);
})();

interface EncryptedTokenRecord {
  iv: string;
  tag: string;
  ciphertext: string;
}

const encryptedTokenVault = new Map<string, EncryptedTokenRecord>();
const encryptedAppSecretVault = new Map<string, EncryptedTokenRecord>();
const encryptedVerifyTokenVault = new Map<string, EncryptedTokenRecord>();

function encryptSecret(value: string): EncryptedTokenRecord {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', tokenKeyBuffer, iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

function decryptSecret(record: EncryptedTokenRecord | undefined): string | null {
  if (!record) return null;
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      tokenKeyBuffer,
      Buffer.from(record.iv, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(record.tag, 'base64'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(record.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    return plaintext || null;
  } catch {
    return null;
  }
}

function hashVerifyToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

// Short-lived single-use signup nonces to validate Embedded Signup completion calls
const pendingSignupStates = new Map<
  string,
  { onboardingMode: 'new_number' | 'coexistence'; expiresAt: number }
>();

function pruneExpiredSignupStates(): void {
  const now = Date.now();
  for (const [key, entry] of pendingSignupStates.entries()) {
    if (entry.expiresAt <= now) {
      pendingSignupStates.delete(key);
    }
  }
}

function storeAccountToken(accountId: string, token: string): string {
  encryptedTokenVault.set(accountId, encryptSecret(token));
  const fingerprint = crypto.createHash('sha256').update(token).digest('hex').slice(0, 12);
  return `tok_${fingerprint}`;
}

function storeAccountAppSecret(accountId: string, appSecret: string): void {
  encryptedAppSecretVault.set(accountId, encryptSecret(appSecret));
}

function resolveAccountAppSecret(accountId: string): string | null {
  const value = decryptSecret(encryptedAppSecretVault.get(accountId));
  if (!value) encryptedAppSecretVault.delete(accountId);
  return value;
}

function storeAccountVerifyToken(accountId: string, verifyToken: string): string {
  encryptedVerifyTokenVault.set(accountId, encryptSecret(verifyToken));
  return hashVerifyToken(verifyToken);
}

function resolveAccountVerifyToken(accountId: string): string | null {
  const value = decryptSecret(encryptedVerifyTokenVault.get(accountId));
  if (!value) encryptedVerifyTokenVault.delete(accountId);
  return value;
}

function resolveAccountToken(accountId: string): {
  token: string | null;
  source: 'embedded_signup' | 'manual_credentials' | 'env_system_token' | 'missing';
} {
  const plaintext = decryptSecret(encryptedTokenVault.get(accountId));
  if (plaintext) {
    const account = db.accounts.find((a) => a.id === accountId);
    return {
      token: plaintext,
      source: account?.connectionType === 'manual' ? 'manual_credentials' : 'embedded_signup',
    };
  }
  encryptedTokenVault.delete(accountId);
  const envToken = process.env.META_ACCESS_TOKEN?.trim();
  if (envToken) {
    return { token: envToken, source: 'env_system_token' };
  }
  return { token: null, source: 'missing' };
}

// ---------------------------------------------------------------------------
// Persistent Non-Secret CRM Data Store (data/crm-store.json, gitignored)
// ---------------------------------------------------------------------------
type StoredAccountStatus =
  | 'waiting_verification'
  | 'registration_pending'
  | 'webhook_pending'
  | 'connected'
  | 'failed'
  | 'disconnected';

interface StoredAccount {
  id: string;
  connectionType?: 'embedded_signup' | 'manual';
  inboxName?: string;
  metaAppId?: string;
  businessPortfolioId?: string;
  businessPortfolioName?: string;
  wabaId: string;
  wabaName: string;
  phoneNumberId: string;
  displayPhoneNumber: string;
  verifiedName?: string;
  onboardingMode: 'new_number' | 'coexistence';
  status: StoredAccountStatus;
  webhookSubscribed: boolean;
  webhookStatus?: 'pending' | 'verified';
  webhookVerifiedAt?: string;
  webhookVerifyTokenHash?: string;
  codeVerificationStatus?: string;
  isOnBizApp?: boolean;
  platformType?: string;
  qualityRating?: string;
  tokenRef: string;
  lastError?: string;
  lastVerifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredWebhookEvent {
  id: string;
  accountId: string;
  source: 'meta' | 'whatsapp_manual';
  field: string;
  signatureVerified: boolean;
  receivedAt: string;
}

interface StoredContact {
  id: string;
  name: string;
  phone: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredConversation {
  id: string;
  accountId: string;
  contactPhone: string;
  contactName: string;
  lastMessageText?: string;
  lastMessageDirection?: 'inbound' | 'outbound';
  lastMessageAt?: string;
  lastInboundAt?: string;
  unreadCount: number;
  createdAt: string;
  updatedAt: string;
}

interface StoredMessage {
  id: string;
  conversationId: string;
  accountId: string;
  metaMessageId?: string;
  direction: 'inbound' | 'outbound';
  type: 'text' | 'template' | 'image' | 'document' | 'audio' | 'video' | 'unknown';
  body: string;
  templateName?: string;
  status: 'received' | 'accepted' | 'sent' | 'delivered' | 'read' | 'failed';
  errorMessage?: string;
  timestamp: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredSendHistory {
  id: string;
  accountId: string;
  accountPhone: string;
  recipientPhone: string;
  recipientName?: string;
  mode: 'text' | 'template';
  bodyPreview: string;
  templateName?: string;
  templateLanguage?: string;
  metaMessageId?: string;
  status: 'accepted' | 'sent' | 'delivered' | 'read' | 'failed';
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredTemplateDraft {
  id: string;
  accountId: string;
  wabaId?: string;
  metaTemplateId?: string;
  name: string;
  category: 'UTILITY' | 'MARKETING' | 'AUTHENTICATION';
  language: string;
  headerText?: string;
  bodyText: string;
  footerText?: string;
  sampleVars: string[];
  status: 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';
  rejectedReason?: string;
  submittedAt?: string;
  createdAt: string;
  updatedAt: string;
}

interface CrmDatabase {
  accounts: StoredAccount[];
  contacts: StoredContact[];
  conversations: StoredConversation[];
  messages: StoredMessage[];
  sendHistory: StoredSendHistory[];
  webhookEvents: StoredWebhookEvent[];
  templateDrafts: StoredTemplateDraft[];
  webhookLastVerifiedAt: string | null;
  webhookLastEventAt: string | null;
  publicMetaConfig?: PublicMetaConfigOverride;
}

const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'crm-store.json');

if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid store path configuration.');
}

function emptyDatabase(): CrmDatabase {
  return {
    accounts: [],
    contacts: [],
    conversations: [],
    messages: [],
    sendHistory: [],
    webhookEvents: [],
    templateDrafts: [],
    webhookLastVerifiedAt: null,
    webhookLastEventAt: null,
  };
}

function normalizeLegacyAccountStatus(raw: string): StoredAccountStatus {
  if (raw === 'pending_registration') return 'registration_pending';
  if (raw === 'error') return 'failed';
  if (
    raw === 'waiting_verification' ||
    raw === 'registration_pending' ||
    raw === 'webhook_pending' ||
    raw === 'connected' ||
    raw === 'failed' ||
    raw === 'disconnected'
  ) {
    return raw;
  }
  return 'failed';
}

function loadDatabase(): CrmDatabase {
  try {
    if (!fs.existsSync(STORE_PATH)) {
      return emptyDatabase();
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    const accounts: StoredAccount[] = Array.isArray(parsed.accounts)
      ? parsed.accounts.map((a: Record<string, unknown>) => ({
          ...(a as unknown as StoredAccount),
          status: normalizeLegacyAccountStatus(String(a.status || '')),
          tokenRef: typeof a.tokenRef === 'string' ? a.tokenRef : 'tok_unset',
        }))
      : [];
    const rawPublicMeta =
      parsed.publicMetaConfig && typeof parsed.publicMetaConfig === 'object'
        ? (parsed.publicMetaConfig as Record<string, unknown>)
        : undefined;
    const publicMetaConfig: PublicMetaConfigOverride | undefined = rawPublicMeta
      ? {
          ...(typeof rawPublicMeta.appId === 'string' && /^\d{5,32}$/.test(rawPublicMeta.appId)
            ? { appId: rawPublicMeta.appId }
            : {}),
          ...(typeof rawPublicMeta.configId === 'string' &&
          /^\d{5,32}$/.test(rawPublicMeta.configId)
            ? { configId: rawPublicMeta.configId }
            : {}),
          ...(typeof rawPublicMeta.graphApiVersion === 'string' &&
          /^v\d{1,2}\.\d{1,2}$/.test(rawPublicMeta.graphApiVersion)
            ? { graphApiVersion: rawPublicMeta.graphApiVersion }
            : {}),
          ...(typeof rawPublicMeta.updatedAt === 'string'
            ? { updatedAt: rawPublicMeta.updatedAt }
            : {}),
        }
      : undefined;
    return {
      accounts,
      contacts: Array.isArray(parsed.contacts) ? parsed.contacts : [],
      conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      sendHistory: Array.isArray(parsed.sendHistory) ? parsed.sendHistory : [],
      webhookEvents: Array.isArray(parsed.webhookEvents) ? parsed.webhookEvents.slice(0, 200) : [],
      templateDrafts: Array.isArray(parsed.templateDrafts) ? parsed.templateDrafts : [],
      webhookLastVerifiedAt:
        typeof parsed.webhookLastVerifiedAt === 'string' ? parsed.webhookLastVerifiedAt : null,
      webhookLastEventAt:
        typeof parsed.webhookLastEventAt === 'string' ? parsed.webhookLastEventAt : null,
      ...(publicMetaConfig ? { publicMetaConfig } : {}),
    };
  } catch {
    return emptyDatabase();
  }
}

const db: CrmDatabase = loadDatabase();

function persistDatabase(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tempPath = path.resolve(DATA_DIR, `crm-store.${crypto.randomBytes(6).toString('hex')}.tmp`);
  if (!tempPath.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid temp store path.');
  }
  fs.writeFileSync(tempPath, JSON.stringify(db, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tempPath, STORE_PATH);
}

// ---------------------------------------------------------------------------
// Validation & Formatting Helpers
// ---------------------------------------------------------------------------
const E164_REGEX = /^\+[1-9][0-9]{6,14}$/;
const DIGITS_ONLY_REGEX = /^[0-9]{1,64}$/;
const ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  const withPlus = cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
  if (!E164_REGEX.test(withPlus)) return null;
  return withPlus;
}

function toMetaWaId(e164: string): string {
  return e164.replace(/^\+/, '');
}

function safeTrim(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function neutralizeCsvCell(value: string, isPhone = false): string {
  const str = String(value ?? '');
  const safe = !isPhone && /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function enrichAccount(account: StoredAccount) {
  const resolved = resolveAccountToken(account.id);
  const { webhookVerifyTokenHash: _omitHash, ...safeAccount } = account;
  return {
    ...safeAccount,
    connectionType: account.connectionType || 'embedded_signup',
    webhookStatus: account.webhookStatus || (account.webhookSubscribed ? 'verified' : 'pending'),
    hasServerToken: Boolean(resolved.token),
    hasAppSecret: Boolean(resolveAccountAppSecret(account.id)),
    tokenSource: resolved.source,
  };
}

function enrichConversation(conv: StoredConversation) {
  const account = db.accounts.find((a) => a.id === conv.accountId);
  const lastInboundMs = conv.lastInboundAt ? Date.parse(conv.lastInboundAt) : NaN;
  const nowMs = Date.now();
  const windowOpen =
    Number.isFinite(lastInboundMs) && nowMs - lastInboundMs < CUSTOMER_SERVICE_WINDOW_MS;
  const windowExpiresAt = Number.isFinite(lastInboundMs)
    ? new Date(lastInboundMs + CUSTOMER_SERVICE_WINDOW_MS).toISOString()
    : null;
  return {
    ...conv,
    accountPhone: account?.displayPhoneNumber,
    windowOpen,
    windowExpiresAt,
  };
}

function getContactNameByPhone(phone: string): string | null {
  const contact = db.contacts.find((c) => c.phone === phone);
  return contact ? contact.name : null;
}

function isLocalLoopbackHost(urlOrHost: string): boolean {
  const lower = urlOrHost.toLowerCase();
  return (
    lower.includes('localhost') ||
    lower.includes('127.0.0.1') ||
    lower.includes('0.0.0.0') ||
    lower.includes('[::1]')
  );
}

function isDevPreviewOrLocalHost(urlOrHost: string): boolean {
  const lower = urlOrHost.toLowerCase();
  return lower.includes('ais-dev-') || isLocalLoopbackHost(lower);
}

function normalizeHttpBaseUrl(raw: string | undefined): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return '';
  return trimmed;
}

function getConfiguredPublicUrl(): string {
  const publicUrl = normalizeHttpBaseUrl(process.env.PUBLIC_URL);
  if (publicUrl && !isLocalLoopbackHost(publicUrl)) {
    return publicUrl;
  }
  return '';
}

function getBaseAppUrl(req: Request): string {
  const isProd = process.env.NODE_ENV === 'production';

  // 1. Explicit PUBLIC_URL (trimmed, no trailing slash) always wins whenever set
  const publicUrl = getConfiguredPublicUrl();
  if (publicUrl) {
    return publicUrl;
  }

  // 2. Active incoming request origin when it is a real public host (not ais-dev or loopback)
  const rawProto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol;
  const rawHost = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || '';
  const proto = rawHost && !isDevPreviewOrLocalHost(rawHost) ? 'https' : rawProto || 'http';
  const reqOrigin = rawHost ? normalizeHttpBaseUrl(`${proto}://${rawHost}`) : '';

  if (reqOrigin && !isDevPreviewOrLocalHost(rawHost)) {
    return reqOrigin;
  }

  // 3. Explicit APP_URL when it points to a non-ais-dev, non-loopback public URL
  const envUrl = normalizeHttpBaseUrl(process.env.APP_URL);
  if (envUrl && !isDevPreviewOrLocalHost(envUrl)) {
    return envUrl;
  }

  // 4. Never fall back to localhost / 127.0.0.1 in production
  if (isProd) {
    return '';
  }

  // 5. Dev/preview fallback (always paired with getCallbackUrlWarning)
  const rawPublicUrl = normalizeHttpBaseUrl(process.env.PUBLIC_URL);
  if (rawPublicUrl && !isLocalLoopbackHost(rawPublicUrl)) {
    return rawPublicUrl;
  }
  if (envUrl) {
    return envUrl;
  }
  return reqOrigin;
}

function getCallbackUrlWarning(callbackUrl: string): string | undefined {
  if (!callbackUrl || callbackUrl.startsWith('/')) {
    return 'PUBLIC_URL is not configured and no public HTTPS host was detected. Deploy on a public HTTPS URL or set PUBLIC_URL (without trailing slash) so Meta can verify your webhook.';
  }
  if (callbackUrl.toLowerCase().includes('ais-dev-')) {
    return 'This URL is the auth-gated AI Studio preview host (ais-dev-*), which redirects Meta webhook requests to a sign-in page. Deploy on a public HTTPS URL or set PUBLIC_URL to generate a reachable webhook URL for Meta verification.';
  }
  if (isLocalLoopbackHost(callbackUrl)) {
    return 'Localhost URLs cannot be verified by Meta. Deploy on a public HTTPS URL or set PUBLIC_URL (without trailing slash) in your backend environment.';
  }
  return undefined;
}

function getWebhookCallbackUrl(req: Request): string {
  const base = getBaseAppUrl(req);
  return base ? `${base}/api/webhooks/meta` : '/api/webhooks/meta';
}

function getManualWebhookCallbackUrl(req: Request): string {
  const base = getBaseAppUrl(req);
  return base ? `${base}/api/webhook/whatsapp` : '/api/webhook/whatsapp';
}

function getGraphApiVersion(): string {
  return resolveGraphApiVersion(db.publicMetaConfig);
}

function getMetaGraphBase(): string {
  return resolveMetaGraphBase(db.publicMetaConfig);
}

function getMetaEnvConfig() {
  return readMetaEnvConfig(db.publicMetaConfig);
}

function parseMetaErrorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === 'object') {
    const err = (payload as Record<string, unknown>).error;
    if (err && typeof err === 'object') {
      const e = err as Record<string, unknown>;
      const msg = typeof e.message === 'string' ? e.message : fallback;
      const code = typeof e.code === 'number' ? ` (Meta code ${e.code})` : '';
      const subcode = typeof e.error_subcode === 'number' ? `/${e.error_subcode}` : '';
      const details =
        e.error_data &&
        typeof e.error_data === 'object' &&
        typeof (e.error_data as Record<string, unknown>).details === 'string'
          ? ` — ${(e.error_data as Record<string, unknown>).details}`
          : '';
      return `${msg}${code}${subcode}${details}`.slice(0, 512);
    }
  }
  return fallback.slice(0, 512);
}

// ---------------------------------------------------------------------------
// Meta Graph API Verification Helpers (Zero Trust on Browser-Supplied IDs)
// ---------------------------------------------------------------------------
interface DebugTokenResult {
  valid: boolean;
  error?: string;
  scopes: string[];
  authorizedWabaIds: string[];
  hasUnrestrictedWaScope: boolean;
}

async function debugMetaToken(
  inputToken: string,
  meta: ReturnType<typeof getMetaEnvConfig>,
): Promise<DebugTokenResult> {
  if (!meta.appId || !meta.appSecret) {
    return {
      valid: false,
      error: 'META_APP_ID and META_APP_SECRET are required to validate Meta access tokens.',
      scopes: [],
      authorizedWabaIds: [],
      hasUnrestrictedWaScope: false,
    };
  }

  const appAccessToken = `${meta.appId}|${meta.appSecret}`;
  const url = `${getMetaGraphBase()}/debug_token?input_token=${encodeURIComponent(inputToken)}`;
  const resp = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${appAccessToken}` },
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok || !payload?.data || typeof payload.data !== 'object') {
    return {
      valid: false,
      error: parseMetaErrorMessage(payload, 'Meta debug_token verification failed.'),
      scopes: [],
      authorizedWabaIds: [],
      hasUnrestrictedWaScope: false,
    };
  }

  const data = payload.data as Record<string, unknown>;
  if (data.is_valid !== true) {
    return {
      valid: false,
      error: 'Meta reports that the returned access token is invalid or expired.',
      scopes: [],
      authorizedWabaIds: [],
      hasUnrestrictedWaScope: false,
    };
  }
  if (typeof data.app_id === 'string' && data.app_id !== meta.appId) {
    return {
      valid: false,
      error: 'Access token does not belong to the configured META_APP_ID.',
      scopes: [],
      authorizedWabaIds: [],
      hasUnrestrictedWaScope: false,
    };
  }

  const scopes = Array.isArray(data.scopes)
    ? data.scopes.filter((s): s is string => typeof s === 'string')
    : [];
  const granular = Array.isArray(data.granular_scopes)
    ? (data.granular_scopes as Array<Record<string, unknown>>)
    : [];

  const wabaIdSet = new Set<string>();
  let hasUnrestrictedWaScope = false;

  for (const g of granular) {
    const scopeName = typeof g?.scope === 'string' ? g.scope : '';
    if (
      scopeName === 'whatsapp_business_management' ||
      scopeName === 'whatsapp_business_messaging'
    ) {
      if (Array.isArray(g.target_ids) && g.target_ids.length > 0) {
        for (const id of g.target_ids) {
          if (typeof id === 'string' && DIGITS_ONLY_REGEX.test(id)) {
            wabaIdSet.add(id);
          }
        }
      } else {
        hasUnrestrictedWaScope = true;
      }
    }
  }

  return {
    valid: true,
    scopes,
    authorizedWabaIds: Array.from(wabaIdSet),
    hasUnrestrictedWaScope,
  };
}

interface VerifiedPhoneInfo {
  id: string;
  displayPhoneNumber: string;
  verifiedName?: string;
  qualityRating?: string;
  status: string;
  codeVerificationStatus?: string;
  platformType?: string;
  isOnBizApp?: boolean;
}

async function fetchWabaPhoneNumbers(
  wabaId: string,
  accessToken: string,
): Promise<{ phones: VerifiedPhoneInfo[]; error?: string }> {
  const url = `${getMetaGraphBase()}/${encodeURIComponent(wabaId)}/phone_numbers?fields=id,display_phone_number,verified_name,quality_rating,status,code_verification_status,platform_type,is_on_biz_app&limit=100`;
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    return {
      phones: [],
      error: parseMetaErrorMessage(payload, 'Unable to read phone numbers for this WABA from Meta.'),
    };
  }
  const list = Array.isArray(payload.data) ? payload.data : [];
  const phones: VerifiedPhoneInfo[] = list
    .filter((p: Record<string, unknown>) => p && typeof p.id === 'string')
    .map((p: Record<string, unknown>) => ({
      id: String(p.id),
      displayPhoneNumber:
        typeof p.display_phone_number === 'string' ? p.display_phone_number.slice(0, 32) : String(p.id),
      verifiedName: typeof p.verified_name === 'string' ? p.verified_name.slice(0, 160) : undefined,
      qualityRating: typeof p.quality_rating === 'string' ? p.quality_rating.slice(0, 32) : undefined,
      status: typeof p.status === 'string' ? p.status.toUpperCase() : 'UNKNOWN',
      codeVerificationStatus:
        typeof p.code_verification_status === 'string'
          ? p.code_verification_status.toUpperCase()
          : undefined,
      platformType: typeof p.platform_type === 'string' ? p.platform_type.toUpperCase() : undefined,
      isOnBizApp: typeof p.is_on_biz_app === 'boolean' ? p.is_on_biz_app : undefined,
    }));
  return { phones };
}

async function checkWebhookSubscribed(
  wabaId: string,
  accessToken: string,
  appId: string,
): Promise<{ subscribed: boolean; error?: string }> {
  try {
    const resp = await fetch(
      `${getMetaGraphBase()}/${encodeURIComponent(wabaId)}/subscribed_apps`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const payload = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        subscribed: false,
        error: parseMetaErrorMessage(payload, 'Could not verify webhook subscription with Meta.'),
      };
    }
    const apps = Array.isArray(payload.data) ? payload.data : [];
    const matched = apps.some((entry: Record<string, unknown>) => {
      const appData = entry?.whatsapp_business_api_data as Record<string, unknown> | undefined;
      if (!appId) return Boolean(appData?.id);
      return String(appData?.id || '') === appId;
    });
    return { subscribed: matched };
  } catch (err) {
    return {
      subscribed: false,
      error: err instanceof Error ? err.message : 'Network error verifying webhook subscription.',
    };
  }
}

async function subscribeAppToWaba(
  wabaId: string,
  accessToken: string,
): Promise<{ subscribed: boolean; error?: string }> {
  try {
    const resp = await fetch(
      `${getMetaGraphBase()}/${encodeURIComponent(wabaId)}/subscribed_apps`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    const payload = await resp.json().catch(() => ({}));
    if (!resp.ok || payload?.success === false) {
      return {
        subscribed: false,
        error: parseMetaErrorMessage(payload, 'Meta rejected the webhook subscription request.'),
      };
    }
    return { subscribed: true };
  } catch (err) {
    return {
      subscribed: false,
      error: err instanceof Error ? err.message : 'Network error subscribing app webhook.',
    };
  }
}

function deriveAccountStatus(params: {
  onboardingMode: 'new_number' | 'coexistence';
  phoneStatus: string;
  codeVerificationStatus?: string;
  isOnBizApp?: boolean;
  webhookSubscribed: boolean;
  registeredNow: boolean;
}): { status: StoredAccountStatus; reason?: string } {
  const {
    onboardingMode,
    phoneStatus,
    codeVerificationStatus,
    isOnBizApp,
    webhookSubscribed,
    registeredNow,
  } = params;

  if (onboardingMode === 'coexistence') {
    // Coexistence does not use Cloud API /register when already active on WhatsApp Business App
    if (isOnBizApp === false && phoneStatus !== 'CONNECTED') {
      return {
        status: 'waiting_verification',
        reason:
          'Meta does not report this number as active on the WhatsApp Business App yet. Finish verification/linking inside Meta Embedded Signup.',
      };
    }
    if (!webhookSubscribed) {
      return {
        status: 'webhook_pending',
        reason: 'Account authorized, but webhook subscription to your app has not succeeded yet.',
      };
    }
    if (phoneStatus === 'CONNECTED' || isOnBizApp === true) {
      return { status: 'connected' };
    }
    return {
      status: 'waiting_verification',
      reason: `Meta phone status is "${phoneStatus}". Complete onboarding verification with Meta.`,
    };
  }

  // Standard Cloud API new business number
  const isVerified = codeVerificationStatus === 'VERIFIED' || phoneStatus === 'CONNECTED' || registeredNow;
  if (!isVerified) {
    return {
      status: 'waiting_verification',
      reason: `Phone number verification status is "${codeVerificationStatus || phoneStatus}". Complete SMS or voice verification in Meta.`,
    };
  }

  const isRegistered = phoneStatus === 'CONNECTED' || registeredNow;
  if (!isRegistered) {
    return {
      status: 'registration_pending',
      reason:
        'Phone number is verified but must complete Cloud API 2FA PIN registration within 14 days of Embedded Signup.',
    };
  }

  if (!webhookSubscribed) {
    return {
      status: 'webhook_pending',
      reason: 'Phone number is registered, but webhook subscription to your app is still pending.',
    };
  }

  return { status: 'connected' };
}

const STATUS_RANK: Record<StoredMessage['status'], number> = {
  received: 0,
  accepted: 1,
  sent: 2,
  delivered: 3,
  read: 4,
  failed: 5,
};

// ---------------------------------------------------------------------------
// Express Setup
// ---------------------------------------------------------------------------
const app = express();
app.set('trust proxy', 1);

type RawBodyRequest = Request & { rawBody?: Buffer };
app.use(
  express.json({
    limit: '2mb',
    verify: (req: RawBodyRequest, _res, buf) => {
      if (
        req.originalUrl.startsWith('/api/webhooks/meta') ||
        req.originalUrl.startsWith('/api/webhook/whatsapp')
      ) {
        req.rawBody = Buffer.from(buf);
      }
    },
  }),
);

const DEFAULT_ALLOWED_ORIGINS = [
  'https://warm-dodgerblue-chough-61.hostingersite.com',
];

function getAllowedCorsOrigins(): Set<string> {
  const fromEnv = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => /^https?:\/\//i.test(o));
  return new Set([...DEFAULT_ALLOWED_ORIGINS, ...fromEnv]);
}

app.use('/api', (req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');

  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.replace(/\/+$/, '') : '';
  if (origin && getAllowedCorsOrigins().has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
});

// ---------------------------------------------------------------------------
// 1. Config Status & Dashboard Summary
// ---------------------------------------------------------------------------
function buildConfigStatusPayload(req: Request) {
  const meta = getMetaEnvConfig();
  const firebase = readFirebaseClientMeta();
  return {
    metaAppId: meta.appId || null,
    metaConfigId: meta.configId || null,
    graphApiVersion: meta.graphApiVersion,
    embeddedSignupVersion: EMBEDDED_SIGNUP_VERSION,
    webhookCallbackUrl: getWebhookCallbackUrl(req),
    webhookFields: REQUIRED_WEBHOOK_FIELDS,
    configured: {
      appId: Boolean(meta.appId),
      appSecret: Boolean(meta.appSecret),
      configId: Boolean(meta.configId),
      webhookVerify: Boolean(meta.webhookVerify),
      systemAccessToken: Boolean(meta.systemAccessToken),
    },
    webhookVerifyEnvSource: meta.webhookVerifyEnvSource,
    publicMetaConfigSource: meta.publicSources,
    publicMetaConfigUpdatedAt: meta.publicUpdatedAt,
    missingEnvVars: meta.missingEnvVars,
    embeddedSignupReady: meta.embeddedSignupReady,
    webhooksReady: meta.webhooksReady,
    webhookLastVerifiedAt: db.webhookLastVerifiedAt,
    webhookLastEventAt: db.webhookLastEventAt,
    firebase,
    storageNotice:
      'Customer Embedded Signup tokens are encrypted in server memory (AES-256-GCM) with only an opaque tokenRef persisted in account records. Never sent to the browser or written in plaintext to disk. Set META_ACCESS_TOKEN as a server secret for persistent API calls across restarts.',
  };
}

app.get('/api/health', (req: Request, res: Response) => {
  const manualCallbackUrl = getManualWebhookCallbackUrl(req);
  res.status(200).json({
    ok: true,
    status: 'ok',
    service: 'whatsapp-crm-backend',
    nodeEnv: process.env.NODE_ENV || 'development',
    graphApiVersion: getGraphApiVersion(),
    manualGraphApiBase: MANUAL_META_GRAPH_BASE,
    manualWebhookCallbackUrl: manualCallbackUrl,
    callbackUrlWarning: getCallbackUrlWarning(manualCallbackUrl) || null,
    routes: [
      '/api/health',
      '/api/config/status',
      '/api/whatsapp/manual/connect',
      '/api/whatsapp/manual/:id/webhook-setup',
      '/api/whatsapp/manual/verify-webhook',
      '/api/webhook/whatsapp',
      '/api/webhooks/meta',
    ],
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/config/status', (req: Request, res: Response) => {
  res.json(buildConfigStatusPayload(req));
});

app.put('/api/config/meta', (req: Request, res: Response) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const forbiddenKeys = ['appSecret', 'META_APP_SECRET', 'webhookVerify', 'META_WEBHOOK_VERIFY', 'accessToken', 'META_ACCESS_TOKEN'];
  for (const key of forbiddenKeys) {
    if (key in body) {
      res.status(400).json({
        error: 'Private secrets cannot be submitted via this endpoint. Set them in server environment variables / Secrets.',
      });
      return;
    }
  }

  const rawAppId = typeof body.metaAppId === 'string' ? body.metaAppId.trim() : '';
  const rawConfigId = typeof body.metaConfigId === 'string' ? body.metaConfigId.trim() : '';
  const rawVersion = typeof body.graphApiVersion === 'string' ? body.graphApiVersion.trim() : '';

  if (!rawAppId || !NUMERIC_META_ID_REGEX.test(rawAppId)) {
    res.status(400).json({ error: 'Meta App ID must be a numeric ID (5 to 32 digits).' });
    return;
  }
  if (!rawConfigId || !NUMERIC_META_ID_REGEX.test(rawConfigId)) {
    res.status(400).json({
      error: 'Embedded Signup Configuration ID must be a numeric ID (5 to 32 digits).',
    });
    return;
  }
  if (rawVersion && !GRAPH_API_VERSION_REGEX.test(rawVersion)) {
    res.status(400).json({ error: 'Graph API version must follow the format v27.0.' });
    return;
  }

  db.publicMetaConfig = {
    appId: rawAppId,
    configId: rawConfigId,
    graphApiVersion: rawVersion || DEFAULT_GRAPH_API_VERSION,
    updatedAt: new Date().toISOString(),
  };
  persistDatabase();
  res.json(buildConfigStatusPayload(req));
});

app.delete('/api/config/meta', (req: Request, res: Response) => {
  delete db.publicMetaConfig;
  persistDatabase();
  res.json(buildConfigStatusPayload(req));
});

app.get('/api/dashboard/summary', (_req: Request, res: Response) => {
  const meta = getMetaEnvConfig();
  const connectedAccounts = db.accounts.filter((a) => a.status === 'connected').length;
  const totalAccounts = db.accounts.length;
  const messagesSent = db.messages.filter(
    (m) => m.direction === 'outbound' && m.status !== 'failed',
  ).length;
  const messagesReceived = db.messages.filter((m) => m.direction === 'inbound').length;

  let connectionStatus:
    | 'connected'
    | 'webhook_pending'
    | 'registration_pending'
    | 'waiting_verification'
    | 'failed'
    | 'configuration_required'
    | 'not_connected' = 'not_connected';

  if (connectedAccounts > 0) {
    connectionStatus = 'connected';
  } else if (db.accounts.some((a) => a.status === 'webhook_pending')) {
    connectionStatus = 'webhook_pending';
  } else if (db.accounts.some((a) => a.status === 'registration_pending')) {
    connectionStatus = 'registration_pending';
  } else if (db.accounts.some((a) => a.status === 'waiting_verification')) {
    connectionStatus = 'waiting_verification';
  } else if (db.accounts.some((a) => a.status === 'failed')) {
    connectionStatus = 'failed';
  } else if (!meta.embeddedSignupReady) {
    connectionStatus = 'configuration_required';
  } else {
    connectionStatus = 'not_connected';
  }

  const recentConversations = [...db.conversations]
    .sort(
      (a, b) =>
        Date.parse(b.lastMessageAt || b.updatedAt) - Date.parse(a.lastMessageAt || a.updatedAt),
    )
    .slice(0, 6)
    .map(enrichConversation);

  res.json({
    connectedAccounts,
    totalAccounts,
    totalContacts: db.contacts.length,
    messagesSent,
    messagesReceived,
    connectionStatus,
    recentConversations,
  });
});

// ---------------------------------------------------------------------------
// 2. WhatsApp Accounts & Official Meta Embedded Signup v4
// ---------------------------------------------------------------------------
app.get('/api/accounts', (_req: Request, res: Response) => {
  res.json({
    accounts: db.accounts.map(enrichAccount),
  });
});

app.post('/api/meta/embedded-signup/start', (req: Request, res: Response) => {
  const meta = getMetaEnvConfig();
  if (!meta.embeddedSignupReady) {
    res.status(503).json({
      error:
        'Meta Embedded Signup requires META_APP_ID, META_APP_SECRET, and META_CONFIG_ID to be configured on the server.',
      missingEnvVars: meta.missingEnvVars,
    });
    return;
  }

  const onboardingMode: 'new_number' | 'coexistence' =
    req.body?.onboardingMode === 'coexistence' ? 'coexistence' : 'new_number';

  pruneExpiredSignupStates();
  const state = crypto.randomBytes(24).toString('base64url');
  pendingSignupStates.set(state, {
    onboardingMode,
    expiresAt: Date.now() + SIGNUP_STATE_TTL_MS,
  });

  const extras: {
    setup: Record<string, unknown>;
    version: string;
    sessionInfoVersion: string;
    featureType?: string;
  } = {
    setup: {},
    version: EMBEDDED_SIGNUP_VERSION,
    sessionInfoVersion: '3',
  };
  if (onboardingMode === 'coexistence') {
    extras.featureType = 'whatsapp_business_app_onboarding';
  }

  res.json({
    state,
    appId: meta.appId,
    configId: meta.configId,
    graphApiVersion: meta.graphApiVersion,
    embeddedSignupVersion: EMBEDDED_SIGNUP_VERSION,
    onboardingMode,
    extras,
  });
});

app.post('/api/meta/embedded-signup/exchange', async (req: Request, res: Response) => {
  const meta = getMetaEnvConfig();
  if (!meta.embeddedSignupReady) {
    res.status(503).json({
      error:
        'Meta Embedded Signup is not configured on this server. Set META_APP_ID, META_APP_SECRET, and META_CONFIG_ID in server environment secrets.',
      missingEnvVars: meta.missingEnvVars,
    });
    return;
  }

  const state = safeTrim(req.body?.state, 128);
  const code = safeTrim(req.body?.code, 2048);
  const claimedWabaId = safeTrim(req.body?.wabaId, 64);
  const claimedPhoneNumberId = safeTrim(req.body?.phoneNumberId, 64);
  const claimedBusinessId = safeTrim(req.body?.businessPortfolioId, 64);
  const isOnBizAppEvent = req.body?.isOnBizAppEvent === true;
  const pin = safeTrim(req.body?.pin, 6);

  pruneExpiredSignupStates();
  const sessionRecord = state ? pendingSignupStates.get(state) : undefined;
  if (!sessionRecord) {
    res.status(400).json({
      error:
        'Invalid or expired Embedded Signup session. Please restart the Connect with Facebook flow.',
    });
    return;
  }
  pendingSignupStates.delete(state);

  const onboardingMode: 'new_number' | 'coexistence' =
    isOnBizAppEvent || sessionRecord.onboardingMode === 'coexistence'
      ? 'coexistence'
      : 'new_number';

  if (!code) {
    res.status(400).json({ error: 'Missing authorization code from Meta Embedded Signup.' });
    return;
  }
  if (claimedWabaId && !DIGITS_ONLY_REGEX.test(claimedWabaId)) {
    res.status(400).json({ error: 'Invalid WABA ID format.' });
    return;
  }
  if (claimedPhoneNumberId && !DIGITS_ONLY_REGEX.test(claimedPhoneNumberId)) {
    res.status(400).json({ error: 'Invalid Phone Number ID format.' });
    return;
  }
  if (claimedBusinessId && !DIGITS_ONLY_REGEX.test(claimedBusinessId)) {
    res.status(400).json({ error: 'Invalid Meta Business Portfolio ID format.' });
    return;
  }
  if (pin && !/^[0-9]{6}$/.test(pin)) {
    res.status(400).json({ error: 'Two-step verification PIN must be exactly 6 digits.' });
    return;
  }

  try {
    // 1. Exchange temporary authorization code server-side (omit redirect_uri for config_id flow)
    const tokenUrl = new URL(`${getMetaGraphBase()}/oauth/access_token`);
    tokenUrl.searchParams.set('client_id', meta.appId);
    tokenUrl.searchParams.set('client_secret', meta.appSecret);
    tokenUrl.searchParams.set('code', code);

    const tokenResp = await fetch(tokenUrl.toString(), { method: 'GET' });
    const tokenData = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || typeof tokenData.access_token !== 'string') {
      res.status(502).json({
        error: parseMetaErrorMessage(
          tokenData,
          'Failed to exchange authorization code with Meta OAuth.',
        ),
      });
      return;
    }

    const accessToken: string = tokenData.access_token;

    // 2. Verify token ownership, app_id, and authorized WABA IDs via Meta /debug_token
    const debugResult = await debugMetaToken(accessToken, meta);
    if (!debugResult.valid) {
      res.status(403).json({
        error: debugResult.error || 'Meta token verification failed.',
      });
      return;
    }

    const hasRequiredScope =
      debugResult.scopes.includes('whatsapp_business_management') ||
      debugResult.scopes.includes('whatsapp_business_messaging') ||
      debugResult.authorizedWabaIds.length > 0;
    if (!hasRequiredScope) {
      const grantedList =
        debugResult.scopes.length > 0 ? debugResult.scopes.join(', ') : 'none';
      res.status(403).json({
        error: `The authorization did not grant whatsapp_business_management or whatsapp_business_messaging permissions (granted: ${grantedList}). In Meta App Dashboard → Facebook Login for Business → Configurations, verify that META_CONFIG_ID (${meta.configId}) uses the WhatsApp Embedded Signup login variation with WhatsApp Cloud API selected.`,
      });
      return;
    }

    // Resolve and strictly authorize WABA ID (never trust browser-supplied ID alone)
    const resolvedWabaId = claimedWabaId || debugResult.authorizedWabaIds[0] || '';
    if (!resolvedWabaId || !DIGITS_ONLY_REGEX.test(resolvedWabaId)) {
      res.status(400).json({
        error:
          'Meta did not return an authorized WhatsApp Business Account ID. Complete account selection inside the popup and retry.',
      });
      return;
    }

    if (
      debugResult.authorizedWabaIds.length > 0 &&
      !debugResult.authorizedWabaIds.includes(resolvedWabaId)
    ) {
      res.status(403).json({
        error:
          'Server-side verification rejected the submitted WABA ID because it is not authorized by the returned Meta access token.',
      });
      return;
    }

    // 3. Fetch authoritative WABA & Meta Business Portfolio info from Graph API
    const wabaResp = await fetch(
      `${getMetaGraphBase()}/${encodeURIComponent(resolvedWabaId)}?fields=id,name,owner_business_info`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const wabaData = await wabaResp.json().catch(() => ({}));
    if (!wabaResp.ok) {
      res.status(502).json({
        error: parseMetaErrorMessage(
          wabaData,
          'Could not retrieve WhatsApp Business Account details from Meta.',
        ),
      });
      return;
    }

    const wabaName =
      typeof wabaData.name === 'string' && wabaData.name.trim()
        ? wabaData.name.trim().slice(0, 160)
        : `WhatsApp Business Account ${resolvedWabaId}`;

    const ownerBiz = wabaData.owner_business_info as Record<string, unknown> | undefined;
    const verifiedBusinessId =
      typeof ownerBiz?.id === 'string' && DIGITS_ONLY_REGEX.test(ownerBiz.id)
        ? ownerBiz.id
        : claimedBusinessId || undefined;
    const verifiedBusinessName =
      typeof ownerBiz?.name === 'string' && ownerBiz.name.trim()
        ? ownerBiz.name.trim().slice(0, 160)
        : undefined;

    // 4. Verify phone number actually belongs to the authorized WABA
    const phoneLookup = await fetchWabaPhoneNumbers(resolvedWabaId, accessToken);
    if (phoneLookup.error) {
      res.status(502).json({ error: phoneLookup.error });
      return;
    }

    let matchedPhone: VerifiedPhoneInfo | undefined;
    if (claimedPhoneNumberId) {
      matchedPhone = phoneLookup.phones.find((p) => p.id === claimedPhoneNumberId);
      if (!matchedPhone) {
        res.status(403).json({
          error:
            'Server-side verification rejected the submitted Phone Number ID because it does not belong to the authorized WhatsApp Business Account.',
        });
        return;
      }
    } else if (phoneLookup.phones.length > 0) {
      matchedPhone = phoneLookup.phones[0];
    }

    if (!matchedPhone) {
      res.status(400).json({
        error:
          'No phone number is associated with this WhatsApp Business Account yet. Complete phone number addition and verification inside Meta Embedded Signup.',
      });
      return;
    }

    // 5. Register phone number ONLY for eligible new Cloud API numbers with PIN (skip for Coexistence)
    let registeredNow = false;
    let warning: string | undefined;

    if (onboardingMode === 'new_number' && pin && matchedPhone.status !== 'CONNECTED') {
      const regResp = await fetch(
        `${getMetaGraphBase()}/${encodeURIComponent(matchedPhone.id)}/register`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ messaging_product: 'whatsapp', pin }),
        },
      );
      const regData = await regResp.json().catch(() => ({}));
      if (regResp.ok && regData?.success !== false) {
        registeredNow = true;
      } else {
        warning = parseMetaErrorMessage(
          regData,
          'Phone number was authorized, but Cloud API registration did not complete.',
        );
      }
    }

    // 6. Subscribe app to WABA webhooks & verify subscription
    const subResult = await subscribeAppToWaba(resolvedWabaId, accessToken);
    let webhookSubscribed = subResult.subscribed;
    if (webhookSubscribed) {
      const verifySub = await checkWebhookSubscribed(resolvedWabaId, accessToken, meta.appId);
      webhookSubscribed = verifySub.subscribed;
      if (!webhookSubscribed && verifySub.error) {
        warning = warning || verifySub.error;
      }
    } else if (subResult.error) {
      warning = warning || subResult.error;
    }

    // 7. Compute honest connection status (ONLY 'connected' when every step succeeded)
    const derived = deriveAccountStatus({
      onboardingMode,
      phoneStatus: matchedPhone.status,
      codeVerificationStatus: matchedPhone.codeVerificationStatus,
      isOnBizApp: matchedPhone.isOnBizApp,
      webhookSubscribed,
      registeredNow,
    });
    const lastError = warning || derived.reason;

    const now = new Date().toISOString();
    let existing = db.accounts.find((a) => a.phoneNumberId === matchedPhone!.id);
    const accountId = existing ? existing.id : `wa_${crypto.randomBytes(8).toString('hex')}`;
    const tokenRef = storeAccountToken(accountId, accessToken);

    if (existing) {
      existing.businessPortfolioId = verifiedBusinessId;
      existing.businessPortfolioName = verifiedBusinessName;
      existing.wabaId = resolvedWabaId;
      existing.wabaName = wabaName;
      existing.displayPhoneNumber = matchedPhone.displayPhoneNumber;
      existing.verifiedName = matchedPhone.verifiedName;
      existing.onboardingMode = onboardingMode;
      existing.status = derived.status;
      existing.webhookSubscribed = webhookSubscribed;
      existing.codeVerificationStatus = matchedPhone.codeVerificationStatus;
      existing.isOnBizApp = matchedPhone.isOnBizApp;
      existing.platformType = matchedPhone.platformType;
      existing.qualityRating = matchedPhone.qualityRating;
      existing.tokenRef = tokenRef;
      existing.lastError = lastError;
      existing.lastVerifiedAt = now;
      existing.updatedAt = now;
    } else {
      existing = {
        id: accountId,
        businessPortfolioId: verifiedBusinessId,
        businessPortfolioName: verifiedBusinessName,
        wabaId: resolvedWabaId,
        wabaName,
        phoneNumberId: matchedPhone.id,
        displayPhoneNumber: matchedPhone.displayPhoneNumber,
        verifiedName: matchedPhone.verifiedName,
        onboardingMode,
        status: derived.status,
        webhookSubscribed,
        codeVerificationStatus: matchedPhone.codeVerificationStatus,
        isOnBizApp: matchedPhone.isOnBizApp,
        platformType: matchedPhone.platformType,
        qualityRating: matchedPhone.qualityRating,
        tokenRef,
        lastError,
        lastVerifiedAt: now,
        createdAt: now,
        updatedAt: now,
      };
      db.accounts.unshift(existing);
    }

    persistDatabase();

    res.status(200).json({
      account: enrichAccount(existing),
      warning: lastError,
    });
  } catch (err) {
    res.status(502).json({
      error:
        err instanceof Error
          ? `Meta API request failed: ${err.message}`
          : 'Unexpected error communicating with Meta Graph API.',
    });
  }
});

app.post('/api/accounts/:id/register', async (req: Request, res: Response) => {
  const accountId = safeTrim(req.params.id, 128);
  const pin = safeTrim(req.body?.pin, 6);
  if (!ID_REGEX.test(accountId)) {
    res.status(400).json({ error: 'Invalid account ID.' });
    return;
  }
  if (!/^[0-9]{6}$/.test(pin)) {
    res.status(400).json({ error: 'Two-step verification PIN must be exactly 6 digits.' });
    return;
  }

  const account = db.accounts.find((a) => a.id === accountId);
  if (!account) {
    res.status(404).json({ error: 'WhatsApp account not found.' });
    return;
  }
  if (account.onboardingMode === 'coexistence') {
    res.status(400).json({
      error:
        'Phone registration via /register is skipped for WhatsApp Business App Coexistence numbers.',
    });
    return;
  }

  const { token } = resolveAccountToken(account.id);
  if (!token) {
    res.status(503).json({
      error:
        'No server-side Meta access token is available for this account. Reconnect via Connect with Facebook or configure META_ACCESS_TOKEN.',
    });
    return;
  }

  const meta = getMetaEnvConfig();

  try {
    const regResp = await fetch(
      `${getMetaGraphBase()}/${encodeURIComponent(account.phoneNumberId)}/register`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ messaging_product: 'whatsapp', pin }),
      },
    );
    const regData = await regResp.json().catch(() => ({}));
    if (!regResp.ok || regData?.success === false) {
      const errMsg = parseMetaErrorMessage(
        regData,
        'Meta rejected the phone number registration request.',
      );
      account.lastError = errMsg;
      account.updatedAt = new Date().toISOString();
      persistDatabase();
      res.status(502).json({ error: errMsg });
      return;
    }

    // Attempt/verify webhook subscription before marking Connected
    let webhookSubscribed = account.webhookSubscribed;
    let webhookError: string | undefined;
    if (!webhookSubscribed) {
      const sub = await subscribeAppToWaba(account.wabaId, token);
      webhookSubscribed = sub.subscribed;
      webhookError = sub.error;
    }
    if (webhookSubscribed) {
      const check = await checkWebhookSubscribed(account.wabaId, token, meta.appId);
      webhookSubscribed = check.subscribed;
      if (!webhookSubscribed && check.error) webhookError = check.error;
    }

    const derived = deriveAccountStatus({
      onboardingMode: account.onboardingMode,
      phoneStatus: 'CONNECTED',
      codeVerificationStatus: 'VERIFIED',
      webhookSubscribed,
      registeredNow: true,
    });

    const now = new Date().toISOString();
    account.webhookSubscribed = webhookSubscribed;
    account.status = derived.status;
    account.lastError = webhookError || derived.reason;
    account.lastVerifiedAt = now;
    account.updatedAt = now;
    persistDatabase();

    res.json({
      account: enrichAccount(account),
      warning: account.lastError,
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to reach Meta Graph API.',
    });
  }
});

app.post('/api/accounts/:id/subscribe-webhook', async (req: Request, res: Response) => {
  const accountId = safeTrim(req.params.id, 128);
  if (!ID_REGEX.test(accountId)) {
    res.status(400).json({ error: 'Invalid account ID.' });
    return;
  }
  const account = db.accounts.find((a) => a.id === accountId);
  if (!account) {
    res.status(404).json({ error: 'WhatsApp account not found.' });
    return;
  }
  const { token } = resolveAccountToken(account.id);
  if (!token) {
    res.status(503).json({
      error:
        'No server-side Meta access token is available. Reconnect via Connect with Facebook or set META_ACCESS_TOKEN.',
    });
    return;
  }

  const meta = getMetaEnvConfig();
  const sub = await subscribeAppToWaba(account.wabaId, token);
  if (!sub.subscribed) {
    const errMsg = sub.error || 'Webhook subscription failed.';
    account.webhookSubscribed = false;
    account.status = 'webhook_pending';
    account.lastError = errMsg;
    account.updatedAt = new Date().toISOString();
    persistDatabase();
    res.status(502).json({ error: errMsg });
    return;
  }

  const verify = await checkWebhookSubscribed(account.wabaId, token, meta.appId);
  const phoneLookup = await fetchWabaPhoneNumbers(account.wabaId, token);
  const phone = phoneLookup.phones.find((p) => p.id === account.phoneNumberId);
  const now = new Date().toISOString();

  account.webhookSubscribed = verify.subscribed;
  if (phone) {
    account.codeVerificationStatus = phone.codeVerificationStatus;
    account.isOnBizApp = phone.isOnBizApp;
    account.platformType = phone.platformType;
    account.qualityRating = phone.qualityRating;
    account.displayPhoneNumber = phone.displayPhoneNumber;
    account.verifiedName = phone.verifiedName;
  }

  const derived = deriveAccountStatus({
    onboardingMode: account.onboardingMode,
    phoneStatus: phone?.status || 'UNKNOWN',
    codeVerificationStatus: phone?.codeVerificationStatus,
    isOnBizApp: phone?.isOnBizApp,
    webhookSubscribed: verify.subscribed,
    registeredNow: false,
  });

  account.status = derived.status;
  account.lastError = verify.error || derived.reason;
  account.lastVerifiedAt = now;
  account.updatedAt = now;
  persistDatabase();

  res.json({
    account: enrichAccount(account),
    warning: account.lastError,
  });
});

app.post('/api/accounts/:id/verify', async (req: Request, res: Response) => {
  const accountId = safeTrim(req.params.id, 128);
  if (!ID_REGEX.test(accountId)) {
    res.status(400).json({ error: 'Invalid account ID.' });
    return;
  }
  const account = db.accounts.find((a) => a.id === accountId);
  if (!account) {
    res.status(404).json({ error: 'WhatsApp account not found.' });
    return;
  }
  const { token } = resolveAccountToken(account.id);
  if (!token) {
    const errMsg =
      'No server-side Meta access token is available to verify this account. Reconnect via Connect with Facebook or set META_ACCESS_TOKEN.';
    account.status = 'failed';
    account.lastError = errMsg;
    account.updatedAt = new Date().toISOString();
    persistDatabase();
    res.status(503).json({ error: errMsg });
    return;
  }

  const meta = getMetaEnvConfig();
  const debugResult = await debugMetaToken(token, meta);
  if (!debugResult.valid) {
    account.status = 'failed';
    account.lastError = debugResult.error || 'Meta token is no longer valid.';
    account.updatedAt = new Date().toISOString();
    persistDatabase();
    res.status(502).json({ error: account.lastError });
    return;
  }

  const phoneLookup = await fetchWabaPhoneNumbers(account.wabaId, token);
  if (phoneLookup.error) {
    account.status = 'failed';
    account.lastError = phoneLookup.error;
    account.updatedAt = new Date().toISOString();
    persistDatabase();
    res.status(502).json({ error: phoneLookup.error });
    return;
  }

  const phone = phoneLookup.phones.find((p) => p.id === account.phoneNumberId);
  if (!phone) {
    const errMsg = 'Phone Number ID was not found under this WhatsApp Business Account in Meta.';
    account.status = 'failed';
    account.lastError = errMsg;
    account.updatedAt = new Date().toISOString();
    persistDatabase();
    res.status(404).json({ error: errMsg });
    return;
  }

  const webhookCheck = await checkWebhookSubscribed(account.wabaId, token, meta.appId);
  const derived = deriveAccountStatus({
    onboardingMode: account.onboardingMode,
    phoneStatus: phone.status,
    codeVerificationStatus: phone.codeVerificationStatus,
    isOnBizApp: phone.isOnBizApp,
    webhookSubscribed: webhookCheck.subscribed,
    registeredNow: false,
  });

  const now = new Date().toISOString();
  account.displayPhoneNumber = phone.displayPhoneNumber;
  account.verifiedName = phone.verifiedName;
  account.codeVerificationStatus = phone.codeVerificationStatus;
  account.isOnBizApp = phone.isOnBizApp;
  account.platformType = phone.platformType;
  account.qualityRating = phone.qualityRating;
  account.webhookSubscribed = webhookCheck.subscribed;
  account.status = derived.status;
  account.lastError = webhookCheck.error || derived.reason;
  account.lastVerifiedAt = now;
  account.updatedAt = now;
  persistDatabase();

  res.json({
    account: enrichAccount(account),
    warning: account.lastError,
  });
});

app.delete('/api/accounts/:id', (req: Request, res: Response) => {
  const accountId = safeTrim(req.params.id, 128);
  if (!ID_REGEX.test(accountId)) {
    res.status(400).json({ error: 'Invalid account ID.' });
    return;
  }
  const idx = db.accounts.findIndex((a) => a.id === accountId);
  if (idx === -1) {
    res.status(404).json({ error: 'WhatsApp account not found.' });
    return;
  }
  db.accounts.splice(idx, 1);
  encryptedTokenVault.delete(accountId);
  encryptedAppSecretVault.delete(accountId);
  encryptedVerifyTokenVault.delete(accountId);
  persistDatabase();
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// 2B. Manual WhatsApp Cloud API Connection Wizard (Graph API v21.0)
// ---------------------------------------------------------------------------
const MANUAL_META_GRAPH_BASE = 'https://graph.facebook.com/v21.0';

function extractMetaErrorFields(payload: unknown): {
  message?: string;
  code?: number;
  subcode?: number;
} {
  if (!payload || typeof payload !== 'object') return {};
  const err = (payload as Record<string, unknown>).error;
  if (!err || typeof err !== 'object') return {};
  const e = err as Record<string, unknown>;
  return {
    message: typeof e.message === 'string' ? e.message : undefined,
    code: typeof e.code === 'number' ? e.code : undefined,
    subcode: typeof e.error_subcode === 'number' ? e.error_subcode : undefined,
  };
}

app.post('/api/whatsapp/manual/connect', async (req: Request, res: Response) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const inboxName = safeTrim(body.inboxName ?? body.inbox_name, 120);
  const phoneNumberId = safeTrim(body.phoneNumberId ?? body.phone_number_id, 64);
  const wabaId = safeTrim(body.wabaId ?? body.waba_id, 64);
  const accessToken = safeTrim(body.accessToken ?? body.access_token, 2048);
  const metaAppId = safeTrim(body.metaAppId ?? body.meta_app_id, 64);
  const metaAppSecret = safeTrim(body.metaAppSecret ?? body.meta_app_secret, 256);

  if (!phoneNumberId || !DIGITS_ONLY_REGEX.test(phoneNumberId)) {
    res.status(400).json({
      source: 'crm_validation',
      error: 'Phone Number ID is required and must contain digits only.',
    });
    return;
  }
  if (!wabaId || !DIGITS_ONLY_REGEX.test(wabaId)) {
    res.status(400).json({
      source: 'crm_validation',
      error: 'Business Account ID (WABA ID) is required and must contain digits only.',
    });
    return;
  }
  if (!accessToken || accessToken.length < 20) {
    res.status(400).json({
      source: 'crm_validation',
      error: 'A valid Meta Access Token is required.',
    });
    return;
  }
  if (metaAppId && !DIGITS_ONLY_REGEX.test(metaAppId)) {
    res.status(400).json({
      source: 'crm_validation',
      error: 'Meta App ID must contain digits only when provided.',
    });
    return;
  }
  if (!metaAppSecret || metaAppSecret.length < 8) {
    res.status(400).json({
      source: 'crm_validation',
      error: 'Meta App Secret is required for webhook signature verification.',
    });
    return;
  }

  try {
    // 1. Validate Phone Number ID and token directly against Meta Graph API v21.0
    const phoneUrl = `${MANUAL_META_GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name,quality_rating`;
    const phoneResp = await fetch(phoneUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const phoneData = await phoneResp.json().catch(() => ({}));
    if (!phoneResp.ok || typeof phoneData?.display_phone_number !== 'string') {
      const metaErr = extractMetaErrorFields(phoneData);
      console.warn(
        `[manual/connect] Meta phone lookup failed | url=${phoneUrl} | status=${phoneResp.status} | code=${metaErr.code ?? 'n/a'} | message=${metaErr.message ?? 'missing display_phone_number'}`,
      );
      const detail = parseMetaErrorMessage(
        phoneData,
        'Meta rejected the Phone Number ID or Access Token.',
      );
      res.status(400).json({
        source: 'meta_graph_api',
        failingStep: 'phone_number_lookup',
        metaStatus: phoneResp.status,
        metaCode: metaErr.code,
        metaSubcode: metaErr.subcode,
        error: `Meta Graph API error (HTTP ${phoneResp.status}): ${detail}`,
      });
      return;
    }

    // 2. Verify Phone Number ID belongs to the supplied WABA ID
    const wabaPhonesUrl = `${MANUAL_META_GRAPH_BASE}/${encodeURIComponent(wabaId)}/phone_numbers?fields=id,display_phone_number,verified_name,quality_rating&limit=100`;
    const wabaPhonesResp = await fetch(wabaPhonesUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const wabaPhonesData = await wabaPhonesResp.json().catch(() => ({}));
    if (!wabaPhonesResp.ok) {
      const metaErr = extractMetaErrorFields(wabaPhonesData);
      console.warn(
        `[manual/connect] Meta WABA phone_numbers lookup failed | url=${wabaPhonesUrl} | status=${wabaPhonesResp.status} | code=${metaErr.code ?? 'n/a'} | message=${metaErr.message ?? 'unknown'}`,
      );
      const detail = parseMetaErrorMessage(
        wabaPhonesData,
        'Meta rejected the Business Account ID (WABA ID) or token permissions.',
      );
      res.status(400).json({
        source: 'meta_graph_api',
        failingStep: 'waba_phone_numbers_lookup',
        metaStatus: wabaPhonesResp.status,
        metaCode: metaErr.code,
        metaSubcode: metaErr.subcode,
        error: `Meta Graph API error (HTTP ${wabaPhonesResp.status}): ${detail}`,
      });
      return;
    }
    const ownedList = Array.isArray(wabaPhonesData?.data) ? wabaPhonesData.data : [];
    const ownsPhone = ownedList.some(
      (item: Record<string, unknown>) => String(item?.id || '') === phoneNumberId,
    );
    if (!ownsPhone) {
      console.warn(
        `[manual/connect] Ownership mismatch | phoneNumberId=${phoneNumberId} | wabaId=${wabaId} | foundCount=${ownedList.length}`,
      );
      res.status(400).json({
        source: 'meta_graph_api',
        failingStep: 'waba_ownership_check',
        error: `Phone Number ID (${phoneNumberId}) does not belong to Business Account ID (${wabaId}). Double-check both IDs in Meta Developer Dashboard.`,
      });
      return;
    }

    const displayPhoneNumber = safeTrim(phoneData.display_phone_number, 32);
    const verifiedName = safeTrim(phoneData.verified_name, 160) || undefined;
    const qualityRating = safeTrim(phoneData.quality_rating, 32) || undefined;
    const nowIso = new Date().toISOString();

    const existing = db.accounts.find((a) => a.phoneNumberId === phoneNumberId);
    const accountId = existing ? existing.id : `wa_${crypto.randomBytes(8).toString('hex')}`;
    const tokenRef = storeAccountToken(accountId, accessToken);
    storeAccountAppSecret(accountId, metaAppSecret);
    const verifyToken = `crm_wh_${crypto.randomBytes(20).toString('hex')}`;
    const verifyTokenHash = storeAccountVerifyToken(accountId, verifyToken);

    const wabaName = inboxName || verifiedName || `WABA ${wabaId}`;

    const record: StoredAccount = {
      id: accountId,
      connectionType: 'manual',
      ...(inboxName ? { inboxName } : {}),
      ...(metaAppId ? { metaAppId } : {}),
      wabaId,
      wabaName,
      phoneNumberId,
      displayPhoneNumber,
      verifiedName,
      onboardingMode: 'new_number',
      status: 'webhook_pending',
      webhookSubscribed: false,
      webhookStatus: 'pending',
      webhookVerifyTokenHash: verifyTokenHash,
      qualityRating,
      tokenRef,
      lastVerifiedAt: nowIso,
      createdAt: existing ? existing.createdAt : nowIso,
      updatedAt: nowIso,
    };

    if (existing) {
      const idx = db.accounts.findIndex((a) => a.id === accountId);
      db.accounts[idx] = record;
    } else {
      db.accounts.unshift(record);
    }
    persistDatabase();

    const callbackUrl = getManualWebhookCallbackUrl(req);
    res.status(200).json({
      accountId,
      callbackUrl,
      callbackUrlWarning: getCallbackUrlWarning(callbackUrl),
      verifyToken,
      account: enrichAccount(record),
    });
  } catch (err) {
    console.error(
      `[manual/connect] Network/unexpected error calling Meta Graph API: ${err instanceof Error ? err.message : String(err)}`,
    );
    res.status(502).json({
      source: 'meta_graph_api',
      error:
        err instanceof Error
          ? `Unable to reach Meta Graph API: ${err.message}`
          : 'Unable to validate credentials against Meta Graph API.',
    });
  }
});

app.get('/api/whatsapp/manual/:id/webhook-setup', (req: Request, res: Response) => {
  const accountId = safeTrim(req.params.id, 128);
  if (!ID_REGEX.test(accountId)) {
    res.status(400).json({ error: 'Invalid account ID.' });
    return;
  }
  const account = db.accounts.find((a) => a.id === accountId);
  if (!account) {
    res.status(404).json({ error: 'WhatsApp account not found.' });
    return;
  }

  let verifyToken = resolveAccountVerifyToken(account.id);
  let rotated = false;
  if (!verifyToken) {
    verifyToken = `crm_wh_${crypto.randomBytes(20).toString('hex')}`;
    account.webhookVerifyTokenHash = storeAccountVerifyToken(account.id, verifyToken);
    account.webhookStatus = 'pending';
    account.webhookVerifiedAt = undefined;
    account.webhookSubscribed = false;
    account.status = 'webhook_pending';
    account.updatedAt = new Date().toISOString();
    rotated = true;
    persistDatabase();
  }

  const callbackUrl = getManualWebhookCallbackUrl(req);
  res.json({
    accountId: account.id,
    callbackUrl,
    callbackUrlWarning: getCallbackUrlWarning(callbackUrl),
    verifyToken,
    rotated,
    displayPhoneNumber: account.displayPhoneNumber,
    inboxName: account.inboxName || account.wabaName,
    status: account.status,
    webhookStatus: account.webhookStatus || (account.webhookSubscribed ? 'verified' : 'pending'),
  });
});

app.post('/api/whatsapp/manual/verify-webhook', async (req: Request, res: Response) => {
  const accountId = safeTrim(req.body?.accountId, 128);
  if (!accountId || !ID_REGEX.test(accountId)) {
    res.status(400).json({ error: 'A valid accountId is required.' });
    return;
  }
  const account = db.accounts.find((a) => a.id === accountId);
  if (!account) {
    res.status(404).json({ error: 'WhatsApp account not found.' });
    return;
  }

  const { token } = resolveAccountToken(account.id);
  if (!token) {
    res.status(503).json({
      error:
        'No server-side Meta access token is active for this account. Reconnect with API credentials to restore it.',
    });
    return;
  }

  try {
    // 1. Subscribe the Meta app to the WABA on Graph API v21.0
    const subResp = await fetch(
      `${MANUAL_META_GRAPH_BASE}/${encodeURIComponent(account.wabaId)}/subscribed_apps`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    const subData = await subResp.json().catch(() => ({}));
    if (!subResp.ok || subData?.success === false) {
      account.lastError = parseMetaErrorMessage(
        subData,
        'Meta could not subscribe the app to this WABA for webhooks.',
      );
      account.updatedAt = new Date().toISOString();
      persistDatabase();
      res.status(400).json({
        ok: false,
        subscribed: false,
        challengeVerified: Boolean(account.webhookVerifiedAt),
        error: account.lastError,
        account: enrichAccount(account),
      });
      return;
    }

    // 2. Confirm subscription via GET /{waba_id}/subscribed_apps
    const checkResp = await fetch(
      `${MANUAL_META_GRAPH_BASE}/${encodeURIComponent(account.wabaId)}/subscribed_apps`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const checkData = await checkResp.json().catch(() => ({}));
    const subscribed = checkResp.ok && Array.isArray(checkData?.data) && checkData.data.length > 0;

    account.webhookSubscribed = subscribed;
    const challengeVerified = Boolean(account.webhookVerifiedAt);
    const nowIso = new Date().toISOString();

    if (subscribed && challengeVerified) {
      account.webhookStatus = 'verified';
      account.status = 'connected';
      account.lastError = undefined;
      account.lastVerifiedAt = nowIso;
      account.updatedAt = nowIso;
      persistDatabase();
      res.json({
        ok: true,
        subscribed: true,
        challengeVerified: true,
        message: 'Webhook verified and app subscribed. Account is now Connected.',
        account: enrichAccount(account),
      });
      return;
    }

    account.webhookStatus = 'pending';
    account.status = 'webhook_pending';
    account.lastError = !subscribed
      ? 'WABA webhook subscription is not active yet.'
      : 'App is subscribed to the WABA, but Meta has not completed the Callback URL verification challenge yet. Paste the Callback URL and Verify Token into Meta Developer Dashboard → WhatsApp → Configuration → Webhook and click Verify and Save.';
    account.updatedAt = nowIso;
    persistDatabase();

    res.json({
      ok: false,
      subscribed,
      challengeVerified,
      message: account.lastError,
      account: enrichAccount(account),
    });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error:
        err instanceof Error
          ? `Failed to verify webhook with Meta: ${err.message}`
          : 'Failed to verify webhook with Meta.',
    });
  }
});

// ---------------------------------------------------------------------------
// 3. Meta Message Templates Manager (List/Sync, Create, Delete via Graph API)
// ---------------------------------------------------------------------------
function isMetaPublicTestAccount(account: {
  displayPhoneNumber?: string;
  verifiedName?: string;
}): boolean {
  const digits = (account.displayPhoneNumber || '').replace(/\D/g, '');
  const verifiedLower = (account.verifiedName || '').trim().toLowerCase();
  if (verifiedLower === 'test number' || verifiedLower.includes('test number')) {
    return true;
  }
  // Meta Cloud API public test numbers typically use +1 555 0xx/1xx ranges
  if (digits.startsWith('1555') && digits.length === 11) {
    return true;
  }
  return false;
}

function parseMetaErrorDetails(
  payload: unknown,
  fallback: string,
): { message: string; code?: number } {
  const errObj =
    payload &&
    typeof payload === 'object' &&
    'error' in payload &&
    typeof (payload as { error?: unknown }).error === 'object'
      ? ((payload as { error: Record<string, unknown> }).error ?? {})
      : null;
  const code = errObj && typeof errObj.code === 'number' ? errObj.code : undefined;
  const message = parseMetaErrorMessage(payload, fallback);
  return { message, code };
}

function formatMetaTemplateItem(
  t: Record<string, unknown>,
  isTestNumber: boolean,
) {
  const components = Array.isArray(t.components)
    ? (t.components as Array<Record<string, unknown>>)
    : [];
  const headerComp = components.find(
    (c) => c && c.type === 'HEADER' && typeof c.text === 'string',
  );
  const bodyComp = components.find(
    (c) => c && c.type === 'BODY' && typeof c.text === 'string',
  );
  const footerComp = components.find(
    (c) => c && c.type === 'FOOTER' && typeof c.text === 'string',
  );
  const headerText = typeof headerComp?.text === 'string' ? headerComp.text : undefined;
  const bodyText = typeof bodyComp?.text === 'string' ? bodyComp.text : '';
  const footerText = typeof footerComp?.text === 'string' ? footerComp.text : undefined;
  const matches = bodyText.match(/\{\{\d+\}\}/g) || [];
  const uniqueVars = new Set(matches);
  const rawRejected =
    typeof t.rejected_reason === 'string' ? t.rejected_reason.trim() : '';
  const rejectedReason =
    rawRejected && rawRejected.toUpperCase() !== 'NONE' ? rawRejected : undefined;
  const name = String(t.name);

  return {
    id: typeof t.id === 'string' ? t.id : undefined,
    name,
    language: String(t.language),
    category: typeof t.category === 'string' ? t.category : 'UTILITY',
    status: typeof t.status === 'string' ? t.status.toUpperCase() : 'PENDING',
    components,
    headerText,
    bodyText,
    footerText,
    variableCount: uniqueVars.size,
    rejectedReason,
    isTestOnly: name === 'hello_world' && !isTestNumber,
  };
}

function formatDraftAsTemplate(d: StoredTemplateDraft) {
  const varMatches: string[] = String(d.bodyText || '').match(/\{\{(\d+)\}\}/g) || [];
  const varIndices = Array.from(new Set(varMatches.map((m) => Number(m.replace(/\D/g, ''))))).filter(
    (n) => Number.isFinite(n) && n > 0,
  );
  const components: Array<Record<string, unknown>> = [];
  if (d.headerText) {
    components.push({ type: 'HEADER', format: 'TEXT', text: d.headerText });
  }
  components.push({ type: 'BODY', text: d.bodyText });
  if (d.footerText) {
    components.push({ type: 'FOOTER', text: d.footerText });
  }
  return {
    id: d.metaTemplateId || d.id,
    draftId: d.id,
    name: d.name,
    category: d.category,
    language: d.language,
    status: d.status,
    components,
    headerText: d.headerText || undefined,
    bodyText: d.bodyText,
    footerText: d.footerText || undefined,
    sampleVars: Array.isArray(d.sampleVars) ? d.sampleVars : [],
    variableCount: varIndices.length,
    rejectedReason: d.rejectedReason || undefined,
    isTestOnly: false,
    isLocalDraft: true,
    hasLocalDraft: true,
    submittedAt: d.submittedAt,
    updatedAt: d.updatedAt,
  };
}

function sanitizeTemplateNameServer(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');
}

app.get('/api/templates/drafts', (req: Request, res: Response) => {
  const accountId = safeTrim(req.query.accountId, 128);
  const drafts = db.templateDrafts
    .filter((d) => !accountId || !d.accountId || d.accountId === accountId)
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    .map(formatDraftAsTemplate);
  res.json({ drafts });
});

app.post('/api/templates/drafts', (req: Request, res: Response) => {
  const idInput = safeTrim(req.body?.id, 128);
  const accountId = safeTrim(req.body?.accountId, 128);
  const name = sanitizeTemplateNameServer(safeTrim(req.body?.name, 512));
  const rawCategory = safeTrim(req.body?.category, 32).toUpperCase();
  const category: 'UTILITY' | 'MARKETING' | 'AUTHENTICATION' =
    rawCategory === 'UTILITY' || rawCategory === 'AUTHENTICATION' ? rawCategory : 'MARKETING';
  const language = safeTrim(req.body?.language, 20) || 'en_US';
  const headerText = safeTrim(req.body?.headerText, 60);
  const bodyText = typeof req.body?.bodyText === 'string' ? req.body.bodyText.slice(0, 1024) : '';
  const footerText = safeTrim(req.body?.footerText, 60);
  const sampleVars: string[] = Array.isArray(req.body?.sampleVars)
    ? req.body.sampleVars.slice(0, 20).map((x: unknown) => safeTrim(x, 200))
    : [];

  if (!name) {
    res.status(400).json({ error: 'Template name is required to save a draft.' });
    return;
  }
  if (!bodyText.trim()) {
    res.status(400).json({ error: 'Template body text is required to save a draft.' });
    return;
  }
  if (accountId && !ID_REGEX.test(accountId)) {
    res.status(400).json({ error: 'Invalid accountId.' });
    return;
  }

  const now = new Date().toISOString();
  let existing = idInput ? db.templateDrafts.find((d) => d.id === idInput) : undefined;
  if (!existing) {
    existing = db.templateDrafts.find(
      (d) =>
        d.status === 'DRAFT' &&
        d.accountId === accountId &&
        d.name === name &&
        d.language === language,
    );
  }

  if (existing) {
    existing.accountId = accountId || existing.accountId;
    existing.name = name;
    existing.category = category;
    existing.language = language;
    existing.headerText = headerText || undefined;
    existing.bodyText = bodyText;
    existing.footerText = footerText || undefined;
    existing.sampleVars = sampleVars;
    existing.status = 'DRAFT';
    existing.updatedAt = now;
    persistDatabase();
    res.json({ draft: formatDraftAsTemplate(existing) });
    return;
  }

  const created: StoredTemplateDraft = {
    id: `tpld_${crypto.randomBytes(8).toString('hex')}`,
    accountId,
    name,
    category,
    language,
    headerText: headerText || undefined,
    bodyText,
    footerText: footerText || undefined,
    sampleVars,
    status: 'DRAFT',
    createdAt: now,
    updatedAt: now,
  };
  db.templateDrafts.unshift(created);
  persistDatabase();
  res.status(201).json({ draft: formatDraftAsTemplate(created) });
});

app.delete('/api/templates/drafts/:id', (req: Request, res: Response) => {
  const id = safeTrim(req.params.id, 128);
  if (!id || !ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Invalid draft ID.' });
    return;
  }
  const idx = db.templateDrafts.findIndex((d) => d.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'Draft not found.' });
    return;
  }
  db.templateDrafts.splice(idx, 1);
  persistDatabase();
  res.json({ ok: true, id });
});

app.get('/api/templates', async (req: Request, res: Response) => {
  const accountId = safeTrim(req.query.accountId, 128);
  if (!accountId || !ID_REGEX.test(accountId)) {
    res.status(400).json({ error: 'Select a WhatsApp Business account first.', templates: [] });
    return;
  }
  const account = db.accounts.find((a) => a.id === accountId);
  const localDraftsForAccount = db.templateDrafts.filter(
    (d) => d.accountId === accountId || (!d.accountId && account),
  );
  if (!account) {
    res.status(404).json({ error: 'WhatsApp account not found.', templates: [] });
    return;
  }
  const { token } = resolveAccountToken(account.id);
  if (!token) {
    const fallbackDrafts = localDraftsForAccount
      .filter((d) => d.status === 'DRAFT' || d.status === 'PENDING')
      .map(formatDraftAsTemplate);
    res.status(503).json({
      error:
        'No server-side Meta access token is available to sync templates. Reconnect via Connect with Facebook or Manual API Credentials.',
      templates: fallbackDrafts,
    });
    return;
  }

  try {
    const url = `${getMetaGraphBase()}/${encodeURIComponent(account.wabaId)}/message_templates?fields=id,name,status,category,language,components,rejected_reason&limit=100`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const payload = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const { message, code } = parseMetaErrorDetails(
        payload,
        'Unable to fetch message templates from Meta.',
      );
      res.status(resp.status >= 400 && resp.status < 500 ? resp.status : 502).json({
        error: code ? `${message} (Meta code ${code})` : message,
        metaErrorCode: code,
        templates: localDraftsForAccount
          .filter((d) => d.status === 'DRAFT' || d.status === 'PENDING')
          .map(formatDraftAsTemplate),
      });
      return;
    }

    const isTestNumber = isMetaPublicTestAccount(account);
    const rawList = Array.isArray(payload.data) ? payload.data : [];
    const seenKeys = new Set<string>();
    const metaTemplates = rawList
      .filter(
        (t: Record<string, unknown>) =>
          t && typeof t.name === 'string' && typeof t.language === 'string',
      )
      .map((t: Record<string, unknown>) => {
        const formatted = formatMetaTemplateItem(t, isTestNumber);
        const key = `${formatted.name}::${formatted.language}`;
        seenKeys.add(key);

        const match = localDraftsForAccount.find(
          (d) => d.name === formatted.name && d.language === formatted.language,
        );
        if (match) {
          // Keep submission record synced with Meta's live status
          const liveUpper = formatted.status.toUpperCase();
          if (
            match.status !== 'DRAFT' &&
            (liveUpper === 'APPROVED' || liveUpper === 'PENDING' || liveUpper === 'REJECTED') &&
            (match.status !== liveUpper ||
              (formatted.rejectedReason || '') !== (match.rejectedReason || ''))
          ) {
            match.status = liveUpper;
            match.metaTemplateId = formatted.id || match.metaTemplateId;
            match.rejectedReason = formatted.rejectedReason || undefined;
            match.updatedAt = new Date().toISOString();
          }
          return {
            ...formatted,
            draftId: match.id,
            sampleVars: match.sampleVars || [],
            hasLocalDraft: match.status === 'DRAFT',
            submittedAt: match.submittedAt,
            updatedAt: match.updatedAt,
          };
        }
        return formatted;
      });

    // Include local drafts / newly submitted pending records not yet returned by Meta
    const extraLocal = localDraftsForAccount
      .filter((d) => !seenKeys.has(`${d.name}::${d.language}`))
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
      .map(formatDraftAsTemplate);

    if (localDraftsForAccount.length > 0) {
      persistDatabase();
    }

    res.json({
      templates: [...extraLocal, ...metaTemplates],
      isTestNumber,
      wabaId: account.wabaId,
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to connect to Meta Graph API.',
      templates: localDraftsForAccount
        .filter((d) => d.status === 'DRAFT' || d.status === 'PENDING')
        .map(formatDraftAsTemplate),
    });
  }
});

async function handleSubmitTemplate(req: Request, res: Response): Promise<void> {
  const accountId = safeTrim(req.body?.accountId, 128);
  const draftId = safeTrim(req.body?.draftId, 128);
  const rawName = safeTrim(req.body?.name, 512);
  const name = sanitizeTemplateNameServer(rawName);
  const category = safeTrim(req.body?.category, 32).toUpperCase();
  const language = safeTrim(req.body?.language, 20);
  const headerText = safeTrim(req.body?.headerText, 60);
  const bodyText =
    typeof req.body?.bodyText === 'string' ? req.body.bodyText.trim().slice(0, 1024) : '';
  const footerText = safeTrim(req.body?.footerText, 60);
  const rawExamples = Array.isArray(req.body?.sampleVars)
    ? req.body.sampleVars
    : Array.isArray(req.body?.bodyExamples)
      ? req.body.bodyExamples
      : [];
  const bodyExamples: string[] = rawExamples.map((x: unknown) => safeTrim(x, 200));

  if (!accountId || !ID_REGEX.test(accountId)) {
    res.status(400).json({ error: 'Select a WhatsApp Business account first.' });
    return;
  }
  const account = db.accounts.find((a) => a.id === accountId);
  if (!account) {
    res.status(404).json({ error: 'WhatsApp account not found.' });
    return;
  }
  const { token } = resolveAccountToken(account.id);
  if (!token) {
    res.status(503).json({
      error: 'No server-side Meta access token is available for this account.',
    });
    return;
  }

  if (!name || !/^[a-z0-9_]{1,512}$/.test(name)) {
    res.status(400).json({
      error:
        'Template name is required and may only contain lowercase letters, numbers, and underscores.',
    });
    return;
  }
  if (!['UTILITY', 'MARKETING', 'AUTHENTICATION'].includes(category)) {
    res.status(400).json({ error: 'Category must be UTILITY, MARKETING, or AUTHENTICATION.' });
    return;
  }
  if (!language || !/^[a-z]{2}(_[A-Z]{2})?$/.test(language)) {
    res.status(400).json({ error: 'Provide a valid language code (e.g. en_US, en, ur).' });
    return;
  }
  if (!bodyText) {
    res.status(400).json({ error: 'Template body text is required.' });
    return;
  }

  const varMatches: string[] = String(bodyText).match(/\{\{(\d+)\}\}/g) || [];
  const varIndices: number[] = Array.from(
    new Set(varMatches.map((m: string) => Number(m.replace(/\D/g, '')))),
  )
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);

  const sampleRow = varIndices.map((idx, pos) => {
    const provided = bodyExamples[pos] || bodyExamples[idx - 1] || '';
    return provided || '';
  });
  const missingSample = varIndices.filter((_, pos) => !sampleRow[pos]);
  if (missingSample.length > 0) {
    res.status(400).json({
      error: `Provide sample values for ${missingSample.map((n) => `{{${n}}}`).join(', ')} (required by Meta for review).`,
    });
    return;
  }

  const components: Array<Record<string, unknown>> = [];
  if (headerText) {
    components.push({
      type: 'HEADER',
      format: 'TEXT',
      text: headerText,
    });
  }

  const bodyComponent: Record<string, unknown> = {
    type: 'BODY',
    text: bodyText,
  };
  if (varIndices.length > 0) {
    bodyComponent.example = {
      body_text: [sampleRow],
    };
  }
  components.push(bodyComponent);

  if (footerText) {
    components.push({
      type: 'FOOTER',
      text: footerText,
    });
  }

  try {
    const url = `${getMetaGraphBase()}/${encodeURIComponent(account.wabaId)}/message_templates`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name,
        category,
        language,
        components,
      }),
    });
    const payload = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const { message, code } = parseMetaErrorDetails(
        payload,
        `Meta rejected template submission (HTTP ${resp.status}).`,
      );
      const userSubcode =
        payload?.error && typeof payload.error === 'object'
          ? (payload.error as Record<string, unknown>).error_user_title ||
            (payload.error as Record<string, unknown>).error_user_msg
          : undefined;
      const detailedMessage =
        typeof userSubcode === 'string' && userSubcode.trim() && !message.includes(userSubcode.trim())
          ? `${message} — ${userSubcode.trim()}`
          : message;
      res.status(resp.status >= 400 && resp.status < 500 ? resp.status : 502).json({
        error: code ? `${detailedMessage} (Meta code ${code})` : detailedMessage,
        metaErrorCode: code,
      });
      return;
    }

    const now = new Date().toISOString();
    const returnedStatus =
      typeof payload.status === 'string' ? payload.status.toUpperCase() : 'PENDING';
    const metaTemplateId = typeof payload.id === 'string' ? payload.id : undefined;

    let record =
      (draftId ? db.templateDrafts.find((d) => d.id === draftId) : undefined) ||
      db.templateDrafts.find(
        (d) => d.accountId === accountId && d.name === name && d.language === language,
      );

    if (record) {
      record.accountId = accountId;
      record.wabaId = account.wabaId;
      record.metaTemplateId = metaTemplateId || record.metaTemplateId;
      record.name = name;
      record.category = category as 'UTILITY' | 'MARKETING' | 'AUTHENTICATION';
      record.language = language;
      record.headerText = headerText || undefined;
      record.bodyText = bodyText;
      record.footerText = footerText || undefined;
      record.sampleVars = sampleRow;
      record.status =
        returnedStatus === 'APPROVED' || returnedStatus === 'REJECTED' ? returnedStatus : 'PENDING';
      record.rejectedReason = undefined;
      record.submittedAt = now;
      record.updatedAt = now;
    } else {
      record = {
        id: `tpld_${crypto.randomBytes(8).toString('hex')}`,
        accountId,
        wabaId: account.wabaId,
        metaTemplateId,
        name,
        category: category as 'UTILITY' | 'MARKETING' | 'AUTHENTICATION',
        language,
        headerText: headerText || undefined,
        bodyText,
        footerText: footerText || undefined,
        sampleVars: sampleRow,
        status:
          returnedStatus === 'APPROVED' || returnedStatus === 'REJECTED'
            ? returnedStatus
            : 'PENDING',
        submittedAt: now,
        createdAt: now,
        updatedAt: now,
      };
      db.templateDrafts.unshift(record);
    }
    persistDatabase();

    res.status(201).json({
      template: {
        id: metaTemplateId || record.id,
        draftId: record.id,
        name,
        category: typeof payload.category === 'string' ? payload.category : category,
        language,
        status: returnedStatus,
        components,
        headerText: headerText || undefined,
        bodyText,
        footerText: footerText || undefined,
        sampleVars: sampleRow,
        variableCount: varIndices.length,
        isTestOnly: false,
        submittedAt: now,
        updatedAt: now,
      },
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to submit template to Meta Graph API.',
    });
  }
}

app.post('/api/templates/submit', handleSubmitTemplate);
app.post('/api/templates', handleSubmitTemplate);

app.delete('/api/templates/:name', async (req: Request, res: Response) => {
  const accountId = safeTrim(req.query.accountId, 128);
  const name = safeTrim(req.params.name, 512);
  if (!accountId || !ID_REGEX.test(accountId)) {
    res.status(400).json({ error: 'accountId query parameter is required.' });
    return;
  }
  if (!name || !/^[a-z0-9_]{1,512}$/i.test(name)) {
    res.status(400).json({ error: 'Invalid template name.' });
    return;
  }
  const account = db.accounts.find((a) => a.id === accountId);
  if (!account) {
    res.status(404).json({ error: 'WhatsApp account not found.' });
    return;
  }
  const { token } = resolveAccountToken(account.id);
  if (!token) {
    res.status(503).json({
      error: 'No server-side Meta access token is available for this account.',
    });
    return;
  }

  try {
    const url = `${getMetaGraphBase()}/${encodeURIComponent(account.wabaId)}/message_templates?name=${encodeURIComponent(name)}`;
    const resp = await fetch(url, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const payload = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const { message, code } = parseMetaErrorDetails(
        payload,
        `Meta rejected template deletion (HTTP ${resp.status}).`,
      );
      res.status(resp.status >= 400 && resp.status < 500 ? resp.status : 502).json({
        error: code ? `${message} (Meta code ${code})` : message,
        metaErrorCode: code,
      });
      return;
    }
    res.json({ ok: true, name });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to delete template on Meta Graph API.',
    });
  }
});

// Backwards-compatible read-only approved templates endpoint
app.get('/api/meta/templates', async (req: Request, res: Response) => {
  const accountId = safeTrim(req.query.accountId, 128);
  if (!accountId || !ID_REGEX.test(accountId)) {
    res.status(400).json({ error: 'Select a connected WhatsApp account first.' });
    return;
  }
  const account = db.accounts.find((a) => a.id === accountId);
  if (!account) {
    res.status(404).json({ error: 'WhatsApp account not found.' });
    return;
  }
  const { token } = resolveAccountToken(account.id);
  if (!token) {
    res.status(503).json({
      error:
        'No server-side Meta access token is available to load approved templates. Reconnect via Connect with Facebook or set META_ACCESS_TOKEN.',
      templates: [],
    });
    return;
  }

  try {
    const url = `${getMetaGraphBase()}/${encodeURIComponent(account.wabaId)}/message_templates?status=APPROVED&fields=id,name,language,category,status,components&limit=100`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const payload = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const { message, code } = parseMetaErrorDetails(
        payload,
        'Unable to fetch approved templates from Meta.',
      );
      res.status(502).json({
        error: code ? `${message} (Meta code ${code})` : message,
        templates: [],
      });
      return;
    }

    const isTestNumber = isMetaPublicTestAccount(account);
    const rawList = Array.isArray(payload.data) ? payload.data : [];
    const templates = rawList
      .filter(
        (t: Record<string, unknown>) =>
          t && typeof t.name === 'string' && typeof t.language === 'string',
      )
      .map((t: Record<string, unknown>) => formatMetaTemplateItem(t, isTestNumber));

    res.json({ templates, isTestNumber });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to connect to Meta Graph API.',
      templates: [],
    });
  }
});

// ---------------------------------------------------------------------------
// 4. Official Meta Webhook Verification & Ingestion (incl. Coexistence fields)
// ---------------------------------------------------------------------------
app.get('/api/webhooks/meta', (req: Request, res: Response) => {
  const meta = getMetaEnvConfig();
  if (!meta.webhookVerify) {
    res.status(503).send('META_WEBHOOK_VERIFY is not configured.');
    return;
  }

  const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : '';
  const token =
    typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : '';
  const challenge =
    typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';

  if (mode === 'subscribe' && timingSafeEqualStr(token, meta.webhookVerify)) {
    db.webhookLastVerifiedAt = new Date().toISOString();
    persistDatabase();
    res.status(200).type('text/plain').send(challenge);
    return;
  }

  res.status(403).send('Webhook verification failed.');
});

function ingestMetaWebhookBody(
  body: Record<string, unknown>,
  source: 'meta' | 'whatsapp_manual',
  signatureVerified: boolean,
): boolean {
  if (!body || body.object !== 'whatsapp_business_account' || !Array.isArray(body.entry)) {
    return false;
  }

  let changed = false;
  const nowIso = new Date().toISOString();
  db.webhookLastEventAt = nowIso;
  changed = true;

  for (const entry of body.entry as Array<Record<string, unknown>>) {
    const changes = Array.isArray(entry?.changes)
      ? (entry.changes as Array<Record<string, unknown>>)
      : [];
    for (const change of changes) {
      const field = typeof change?.field === 'string' ? change.field : '';
      const value = change?.value as Record<string, unknown> | undefined;
      if (!value) continue;

      const metadata = value.metadata as Record<string, unknown> | undefined;
      const phoneNumberId =
        typeof metadata?.phone_number_id === 'string' ? metadata.phone_number_id : '';
      const entryWabaId = typeof entry?.id === 'string' ? entry.id : '';
      const account =
        db.accounts.find((a) => phoneNumberId && a.phoneNumberId === phoneNumberId) ||
        db.accounts.find((a) => entryWabaId && a.wabaId === entryWabaId);
      const accountId = account ? account.id : `unlinked_${phoneNumberId || entryWabaId}`;

      db.webhookEvents.unshift({
        id: `whe_${crypto.randomBytes(6).toString('hex')}`,
        accountId,
        source,
        field: field || 'unknown',
        signatureVerified,
        receivedAt: nowIso,
      });
      if (db.webhookEvents.length > 200) {
        db.webhookEvents.length = 200;
      }

      // Standard incoming messages & status updates
      if (field === 'messages') {
        const contactsMap = new Map<string, string>();
        if (Array.isArray(value.contacts)) {
          for (const c of value.contacts as Array<Record<string, unknown>>) {
            const profile = c?.profile as Record<string, unknown> | undefined;
            if (typeof c?.wa_id === 'string' && typeof profile?.name === 'string') {
              contactsMap.set(c.wa_id, safeTrim(profile.name, 120));
            }
          }
        }

        if (Array.isArray(value.messages)) {
          for (const msg of value.messages as Array<Record<string, unknown>>) {
            const metaMessageId = typeof msg?.id === 'string' ? msg.id.slice(0, 200) : '';
            if (metaMessageId && db.messages.some((m) => m.metaMessageId === metaMessageId)) {
              continue;
            }

            const fromPhone = normalizePhone(msg?.from);
            if (!fromPhone) continue;

            const msgTypeRaw = typeof msg?.type === 'string' ? msg.type : 'unknown';
            let msgType: StoredMessage['type'] = 'unknown';
            let msgBody = '';
            const textObj = msg?.text as Record<string, unknown> | undefined;
            const imageObj = msg?.image as Record<string, unknown> | undefined;
            const docObj = msg?.document as Record<string, unknown> | undefined;
            const videoObj = msg?.video as Record<string, unknown> | undefined;
            const buttonObj = msg?.button as Record<string, unknown> | undefined;
            const interactiveObj = msg?.interactive as Record<string, unknown> | undefined;

            if (msgTypeRaw === 'text' && typeof textObj?.body === 'string') {
              msgType = 'text';
              msgBody = textObj.body.slice(0, 4096);
            } else if (msgTypeRaw === 'image') {
              msgType = 'image';
              msgBody =
                typeof imageObj?.caption === 'string' && imageObj.caption
                  ? imageObj.caption.slice(0, 4096)
                  : '[Image attachment]';
            } else if (msgTypeRaw === 'document') {
              msgType = 'document';
              msgBody =
                typeof docObj?.filename === 'string' && docObj.filename
                  ? `[Document] ${docObj.filename}`.slice(0, 4096)
                  : '[Document attachment]';
            } else if (msgTypeRaw === 'audio') {
              msgType = 'audio';
              msgBody = '[Audio message]';
            } else if (msgTypeRaw === 'video') {
              msgType = 'video';
              msgBody =
                typeof videoObj?.caption === 'string' && videoObj.caption
                  ? videoObj.caption.slice(0, 4096)
                  : '[Video message]';
            } else if (msgTypeRaw === 'button' && typeof buttonObj?.text === 'string') {
              msgType = 'text';
              msgBody = buttonObj.text.slice(0, 4096);
            } else if (msgTypeRaw === 'interactive') {
              msgType = 'text';
              const btnReply = interactiveObj?.button_reply as Record<string, unknown> | undefined;
              const listReply = interactiveObj?.list_reply as Record<string, unknown> | undefined;
              msgBody =
                (typeof btnReply?.title === 'string' ? btnReply.title : '') ||
                (typeof listReply?.title === 'string' ? listReply.title : '') ||
                '[Interactive reply]';
            } else {
              msgType = 'unknown';
              msgBody = `[Unsupported message type: ${msgTypeRaw}]`;
            }

            const tsSeconds = Number(msg?.timestamp);
            const timestampIso = Number.isFinite(tsSeconds)
              ? new Date(tsSeconds * 1000).toISOString()
              : nowIso;

            let conv = db.conversations.find(
              (c) => c.accountId === accountId && c.contactPhone === fromPhone,
            );
            const profileName = contactsMap.get(toMetaWaId(fromPhone));
            const resolvedName = getContactNameByPhone(fromPhone) || profileName || fromPhone;

            if (!conv) {
              conv = {
                id: `conv_${crypto.randomBytes(8).toString('hex')}`,
                accountId,
                contactPhone: fromPhone,
                contactName: resolvedName,
                unreadCount: 0,
                createdAt: nowIso,
                updatedAt: nowIso,
              };
              db.conversations.unshift(conv);
            } else if (!getContactNameByPhone(fromPhone) && profileName) {
              conv.contactName = profileName;
            }

            conv.lastMessageText = msgBody;
            conv.lastMessageDirection = 'inbound';
            conv.lastMessageAt = timestampIso;
            conv.lastInboundAt = timestampIso;
            conv.unreadCount = (conv.unreadCount || 0) + 1;
            conv.updatedAt = nowIso;

            db.messages.push({
              id: `msg_${crypto.randomBytes(8).toString('hex')}`,
              conversationId: conv.id,
              accountId,
              metaMessageId: metaMessageId || undefined,
              direction: 'inbound',
              type: msgType,
              body: msgBody,
              status: 'received',
              timestamp: timestampIso,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
            changed = true;
          }
        }

        if (Array.isArray(value.statuses)) {
          for (const st of value.statuses as Array<Record<string, unknown>>) {
            const metaMessageId = typeof st?.id === 'string' ? st.id : '';
            const statusRaw = typeof st?.status === 'string' ? st.status : '';
            if (!metaMessageId || !['sent', 'delivered', 'read', 'failed'].includes(statusRaw)) {
              continue;
            }
            const nextStatus = statusRaw as 'sent' | 'delivered' | 'read' | 'failed';
            const firstErr =
              Array.isArray(st.errors) && st.errors[0] && typeof st.errors[0] === 'object'
                ? (st.errors[0] as Record<string, unknown>)
                : undefined;
            const errDetail =
              nextStatus === 'failed' && firstErr
                ? `${typeof firstErr.title === 'string' ? firstErr.title : 'Delivery failed'}${
                    firstErr.code ? ` (Meta code ${String(firstErr.code)})` : ''
                  }`.slice(0, 512)
                : undefined;

            const msg = db.messages.find((m) => m.metaMessageId === metaMessageId);
            if (msg) {
              if (nextStatus === 'failed' || STATUS_RANK[nextStatus] >= STATUS_RANK[msg.status]) {
                msg.status = nextStatus;
                if (errDetail) msg.errorMessage = errDetail;
                msg.updatedAt = nowIso;
                changed = true;
              }
            }

            const hist = db.sendHistory.find((h) => h.metaMessageId === metaMessageId);
            if (hist) {
              if (nextStatus === 'failed' || STATUS_RANK[nextStatus] >= STATUS_RANK[hist.status]) {
                hist.status = nextStatus;
                if (errDetail) hist.errorMessage = errDetail;
                hist.updatedAt = nowIso;
                changed = true;
              }
            }
          }
        }
      }

      // Coexistence: Echoes of outbound messages sent from WhatsApp Business App
      if (field === 'smb_message_echoes' && Array.isArray(value.messages)) {
        const contactEntry = Array.isArray(value.contacts)
          ? (value.contacts[0] as Record<string, unknown> | undefined)
          : undefined;
        const recipientPhone = normalizePhone(
          typeof contactEntry?.wa_id === 'string' ? contactEntry.wa_id : undefined,
        );
        const profile = contactEntry?.profile as Record<string, unknown> | undefined;
        const recipientName =
          typeof profile?.name === 'string' ? safeTrim(profile.name, 120) : '';

        if (recipientPhone) {
          for (const msg of value.messages as Array<Record<string, unknown>>) {
            const metaMessageId = typeof msg?.id === 'string' ? msg.id.slice(0, 200) : '';
            if (metaMessageId && db.messages.some((m) => m.metaMessageId === metaMessageId)) {
              continue;
            }
            const msgTypeRaw = typeof msg?.type === 'string' ? msg.type : 'unknown';
            const textObj = msg?.text as Record<string, unknown> | undefined;
            const msgBody =
              msgTypeRaw === 'text' && typeof textObj?.body === 'string'
                ? textObj.body.slice(0, 4096)
                : `[Business App ${msgTypeRaw}]`;
            const tsSeconds = Number(msg?.timestamp);
            const timestampIso = Number.isFinite(tsSeconds)
              ? new Date(tsSeconds * 1000).toISOString()
              : nowIso;

            let conv = db.conversations.find(
              (c) => c.accountId === accountId && c.contactPhone === recipientPhone,
            );
            if (!conv) {
              conv = {
                id: `conv_${crypto.randomBytes(8).toString('hex')}`,
                accountId,
                contactPhone: recipientPhone,
                contactName:
                  getContactNameByPhone(recipientPhone) || recipientName || recipientPhone,
                unreadCount: 0,
                createdAt: nowIso,
                updatedAt: nowIso,
              };
              db.conversations.unshift(conv);
            }
            conv.lastMessageText = msgBody;
            conv.lastMessageDirection = 'outbound';
            conv.lastMessageAt = timestampIso;
            conv.updatedAt = nowIso;

            db.messages.push({
              id: `msg_${crypto.randomBytes(8).toString('hex')}`,
              conversationId: conv.id,
              accountId,
              metaMessageId: metaMessageId || undefined,
              direction: 'outbound',
              type: msgTypeRaw === 'text' ? 'text' : 'unknown',
              body: msgBody,
              status: 'sent',
              timestamp: timestampIso,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
            changed = true;
          }
        }
      }

      // Coexistence: Contact sync events from WhatsApp Business App
      if (field === 'smb_app_state_sync' && Array.isArray(value.state_sync)) {
        for (const item of value.state_sync as Array<Record<string, unknown>>) {
          if (item?.type !== 'contact' || !item?.contact || typeof item.contact !== 'object') {
            continue;
          }
          const contact = item.contact as Record<string, unknown>;
          const phone = normalizePhone(contact.phone_number);
          const fullName = safeTrim(contact.full_name || contact.first_name || '', 120);
          if (!phone) continue;

          const existingIdx = db.contacts.findIndex((c) => c.phone === phone);
          if (item.action === 'remove') {
            if (existingIdx !== -1) {
              db.contacts.splice(existingIdx, 1);
              changed = true;
            }
          } else if (item.action === 'add' || item.action === 'edit') {
            if (existingIdx !== -1) {
              if (fullName) db.contacts[existingIdx].name = fullName;
              db.contacts[existingIdx].updatedAt = nowIso;
              changed = true;
            } else {
              db.contacts.push({
                id: `ct_${crypto.randomBytes(8).toString('hex')}`,
                name: fullName || phone,
                phone,
                createdAt: nowIso,
                updatedAt: nowIso,
              });
              changed = true;
            }
          }
        }
      }
    }
  }

  return changed;
}

app.post('/api/webhooks/meta', (req: RawBodyRequest, res: Response) => {
  const meta = getMetaEnvConfig();
  if (!meta.appSecret) {
    res.status(503).json({ error: 'META_APP_SECRET is not configured for webhook verification.' });
    return;
  }

  const sigHeader = req.headers['x-hub-signature-256'];
  if (typeof sigHeader !== 'string' || !sigHeader.startsWith('sha256=') || !req.rawBody) {
    res.status(403).json({ error: 'Missing X-Hub-Signature-256 header.' });
    return;
  }

  const expected =
    'sha256=' + crypto.createHmac('sha256', meta.appSecret).update(req.rawBody).digest('hex');
  if (!timingSafeEqualStr(sigHeader, expected)) {
    res.status(403).json({ error: 'Invalid webhook signature.' });
    return;
  }

  if (ingestMetaWebhookBody(req.body, 'meta', true)) {
    persistDatabase();
  }
  res.status(200).json({ ok: true });
});

// Manual WhatsApp Cloud API Webhook endpoint (GET challenge + POST events)
app.get('/api/webhook/whatsapp', (req: Request, res: Response) => {
  const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : '';
  const token =
    typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : '';
  const challenge =
    typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';

  if (mode !== 'subscribe' || !token || !challenge) {
    res.status(403).send('Webhook verification failed.');
    return;
  }

  const incomingHash = hashVerifyToken(token);
  const nowIso = new Date().toISOString();

  // Check per-account verify tokens first
  const matchedAccount = db.accounts.find(
    (a) =>
      typeof a.webhookVerifyTokenHash === 'string' &&
      timingSafeEqualStr(incomingHash, a.webhookVerifyTokenHash),
  );
  if (matchedAccount) {
    matchedAccount.webhookVerifiedAt = nowIso;
    matchedAccount.webhookStatus = 'verified';
    if (matchedAccount.webhookSubscribed) {
      matchedAccount.status = 'connected';
      matchedAccount.lastError = undefined;
    }
    matchedAccount.updatedAt = nowIso;
    db.webhookLastVerifiedAt = nowIso;
    persistDatabase();
    res.status(200).type('text/plain').send(challenge);
    return;
  }

  // Fallback to global env verify token (META_WEBHOOK_VERIFY / META_WEBHOOK_VERIFY_TOKEN)
  const meta = getMetaEnvConfig();
  if (meta.webhookVerify && timingSafeEqualStr(token, meta.webhookVerify)) {
    db.webhookLastVerifiedAt = nowIso;
    persistDatabase();
    res.status(200).type('text/plain').send(challenge);
    return;
  }

  res.status(403).send('Webhook verification failed.');
});

app.post('/api/webhook/whatsapp', (req: RawBodyRequest, res: Response) => {
  const body = req.body as Record<string, unknown> | undefined;
  const sigHeader = req.headers['x-hub-signature-256'];

  // Find candidate account from payload metadata to locate its stored meta_app_secret
  let candidateSecret: string | null = null;
  if (body && Array.isArray(body.entry)) {
    for (const entry of body.entry as Array<Record<string, unknown>>) {
      const entryWabaId = typeof entry?.id === 'string' ? entry.id : '';
      const changes = Array.isArray(entry?.changes)
        ? (entry.changes as Array<Record<string, unknown>>)
        : [];
      for (const change of changes) {
        const value = change?.value as Record<string, unknown> | undefined;
        const metadata = value?.metadata as Record<string, unknown> | undefined;
        const phoneNumberId =
          typeof metadata?.phone_number_id === 'string' ? metadata.phone_number_id : '';
        const matched =
          db.accounts.find((a) => phoneNumberId && a.phoneNumberId === phoneNumberId) ||
          db.accounts.find((a) => entryWabaId && a.wabaId === entryWabaId);
        if (matched) {
          candidateSecret = resolveAccountAppSecret(matched.id);
          if (candidateSecret) break;
        }
      }
      if (candidateSecret) break;
    }
  }

  const meta = getMetaEnvConfig();
  const secretToVerify = candidateSecret || meta.appSecret || null;
  let signatureVerified = false;

  if (secretToVerify) {
    if (typeof sigHeader !== 'string' || !sigHeader.startsWith('sha256=') || !req.rawBody) {
      console.warn('[webhook/whatsapp] Rejected request: missing X-Hub-Signature-256 header.');
      res.status(403).json({ error: 'Missing X-Hub-Signature-256 header.' });
      return;
    }
    const expected =
      'sha256=' + crypto.createHmac('sha256', secretToVerify).update(req.rawBody).digest('hex');
    if (!timingSafeEqualStr(sigHeader, expected)) {
      console.warn('[webhook/whatsapp] Rejected request: invalid X-Hub-Signature-256 signature.');
      res.status(403).json({ error: 'Invalid webhook signature.' });
      return;
    }
    signatureVerified = true;
  }

  if (body && ingestMetaWebhookBody(body, 'whatsapp_manual', signatureVerified)) {
    persistDatabase();
  }
  res.status(200).json({ ok: true });
});

// ---------------------------------------------------------------------------
// 5. Conversations & Messages Inbox
// ---------------------------------------------------------------------------
app.get('/api/conversations', (req: Request, res: Response) => {
  const search = safeTrim(req.query.search, 120).toLowerCase();
  const list = db.conversations
    .filter((c) => {
      if (!search) return true;
      return (
        c.contactName.toLowerCase().includes(search) ||
        c.contactPhone.toLowerCase().includes(search) ||
        (c.lastMessageText || '').toLowerCase().includes(search)
      );
    })
    .sort(
      (a, b) =>
        Date.parse(b.lastMessageAt || b.updatedAt) - Date.parse(a.lastMessageAt || a.updatedAt),
    )
    .map(enrichConversation);

  res.json({ conversations: list });
});

app.get('/api/conversations/:id/messages', (req: Request, res: Response) => {
  const convId = safeTrim(req.params.id, 128);
  if (!ID_REGEX.test(convId)) {
    res.status(400).json({ error: 'Invalid conversation ID.' });
    return;
  }
  const conv = db.conversations.find((c) => c.id === convId);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const messages = db.messages
    .filter((m) => m.conversationId === convId)
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

  res.json({
    conversation: enrichConversation(conv),
    messages,
  });
});

app.post('/api/conversations/:id/read', (req: Request, res: Response) => {
  const convId = safeTrim(req.params.id, 128);
  if (!ID_REGEX.test(convId)) {
    res.status(400).json({ error: 'Invalid conversation ID.' });
    return;
  }
  const conv = db.conversations.find((c) => c.id === convId);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  if (conv.unreadCount !== 0) {
    conv.unreadCount = 0;
    conv.updatedAt = new Date().toISOString();
    persistDatabase();
  }
  res.json({ conversation: enrichConversation(conv) });
});

// ---------------------------------------------------------------------------
// 6. Send Messages via Official Meta WhatsApp Cloud API
// ---------------------------------------------------------------------------
app.post('/api/messages/send', async (req: Request, res: Response) => {
  const accountId = safeTrim(req.body?.accountId, 128);
  const mode: 'text' | 'template' = req.body?.mode === 'template' ? 'template' : 'text';
  const rawRecipients: unknown[] = Array.isArray(req.body?.recipients)
    ? req.body.recipients.slice(0, 250)
    : [];
  const rawRecipientPayloads: Array<{
    phone?: unknown;
    name?: unknown;
    templateParams?: unknown;
  }> = Array.isArray(req.body?.recipientPayloads)
    ? req.body.recipientPayloads.slice(0, 250)
    : [];
  const textBody = safeTrim(req.body?.text, 4096);
  const templateName = safeTrim(req.body?.templateName, 128);
  const templateLanguage = safeTrim(req.body?.templateLanguage, 32);
  const sharedTemplateParams: string[] = Array.isArray(req.body?.templateParams)
    ? req.body.templateParams.slice(0, 20).map((p: unknown) => safeTrim(p, 512))
    : [];

  if (!accountId || !ID_REGEX.test(accountId)) {
    res.status(400).json({ error: 'Select a connected WhatsApp Business account.' });
    return;
  }
  const account = db.accounts.find((a) => a.id === accountId);
  if (!account) {
    res.status(404).json({ error: 'Selected WhatsApp account was not found.' });
    return;
  }
  if (account.status !== 'connected') {
    res.status(400).json({
      error: `Account ${account.displayPhoneNumber} is not fully connected yet (status: ${account.status}). Complete verification, registration, and webhook setup in WhatsApp Accounts before sending.`,
    });
    return;
  }

  const { token } = resolveAccountToken(account.id);
  if (!token) {
    res.status(503).json({
      error:
        'No server-side Meta access token is available for this account. Reconnect via Connect with Facebook or configure META_ACCESS_TOKEN in server environment secrets.',
    });
    return;
  }

  const recipientItems: Array<{
    rawPhone: string;
    providedName?: string;
    params: string[];
  }> = [];
  const seenRaw = new Set<string>();

  if (rawRecipientPayloads.length > 0) {
    for (const item of rawRecipientPayloads) {
      const rawPhone = typeof item?.phone === 'string' ? item.phone.trim() : '';
      if (!rawPhone || seenRaw.has(rawPhone)) continue;
      seenRaw.add(rawPhone);
      const providedName =
        typeof item?.name === 'string' && item.name.trim()
          ? item.name.trim().slice(0, 120)
          : undefined;
      const params = Array.isArray(item?.templateParams)
        ? item.templateParams.slice(0, 20).map((p: unknown) => safeTrim(p, 512))
        : sharedTemplateParams;
      recipientItems.push({ rawPhone, providedName, params });
    }
  } else {
    for (const r of rawRecipients) {
      const rawPhone = typeof r === 'string' ? r.trim() : '';
      if (!rawPhone || seenRaw.has(rawPhone)) continue;
      seenRaw.add(rawPhone);
      recipientItems.push({ rawPhone, params: sharedTemplateParams });
    }
  }

  if (recipientItems.length === 0) {
    res.status(400).json({ error: 'Provide at least one recipient phone number.' });
    return;
  }

  if (mode === 'text' && !textBody) {
    res.status(400).json({ error: 'Enter a message text before sending.' });
    return;
  }
  if (mode === 'template' && (!templateName || !templateLanguage)) {
    res.status(400).json({ error: 'Select an approved WhatsApp template name and language.' });
    return;
  }

  // Enforce Meta APPROVED status before sending template messages
  if (mode === 'template') {
    const localRecord = db.templateDrafts.find(
      (d) =>
        d.accountId === account.id &&
        d.name === templateName &&
        d.language === templateLanguage,
    );
    try {
      const checkUrl = `${getMetaGraphBase()}/${encodeURIComponent(account.wabaId)}/message_templates?name=${encodeURIComponent(templateName)}&fields=name,language,status,rejected_reason&limit=25`;
      const checkResp = await fetch(checkUrl, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (checkResp.ok) {
        const checkData = (await checkResp.json().catch(() => ({}))) as {
          data?: Array<{ name?: string; language?: string; status?: string; rejected_reason?: string }>;
        };
        const list = Array.isArray(checkData.data) ? checkData.data : [];
        const matched = list.find(
          (item) => item.name === templateName && item.language === templateLanguage,
        );
        if (!matched) {
          res.status(400).json({
            error: `Template "${templateName}" (${templateLanguage}) was not found on Meta. Submit it for approval first in Templates → Verified Templates.`,
          });
          return;
        }
        const liveStatus = String(matched.status || '').toUpperCase();
        if (localRecord && liveStatus && localRecord.status !== liveStatus) {
          if (liveStatus === 'APPROVED' || liveStatus === 'PENDING' || liveStatus === 'REJECTED') {
            localRecord.status = liveStatus;
            localRecord.rejectedReason = matched.rejected_reason || undefined;
            localRecord.updatedAt = new Date().toISOString();
            persistDatabase();
          }
        }
        if (liveStatus !== 'APPROVED') {
          const reasonSuffix =
            liveStatus === 'REJECTED' && matched.rejected_reason
              ? ` Reason: ${matched.rejected_reason}`
              : '';
          res.status(400).json({
            error: `Template "${templateName}" (${templateLanguage}) cannot be sent yet because its live Meta status is ${liveStatus || 'UNAPPROVED'}.${reasonSuffix}`,
          });
          return;
        }
      } else if (localRecord && localRecord.status !== 'APPROVED') {
        res.status(400).json({
          error: `Template "${templateName}" (${templateLanguage}) is currently ${localRecord.status} and cannot be sent until Meta approves it.`,
        });
        return;
      }
    } catch {
      if (localRecord && localRecord.status !== 'APPROVED') {
        res.status(400).json({
          error: `Template "${templateName}" (${templateLanguage}) is currently ${localRecord.status} and cannot be sent until Meta approves it.`,
        });
        return;
      }
    }
  }

  const results: Array<{
    recipientPhone: string;
    recipientName?: string;
    status: 'accepted' | 'failed';
    metaMessageId?: string;
    errorMessage?: string;
    errorCode?: number;
  }> = [];

  for (let i = 0; i < recipientItems.length; i += 1) {
    if (i > 0) {
      // Gentle spacing to respect Meta Cloud API rate limits during bulk sends
      await new Promise((resolve) => setTimeout(resolve, 120));
    }

    const { rawPhone, providedName, params: templateParams } = recipientItems[i];
    const normalized = normalizePhone(rawPhone);
    const nowIso = new Date().toISOString();
    if (!normalized) {
      results.push({
        recipientPhone: rawPhone,
        recipientName: providedName,
        status: 'failed',
        errorMessage: 'Invalid phone number. Use international E.164 format (e.g. +14155550199).',
      });
      continue;
    }

    const recipientName = providedName || getContactNameByPhone(normalized) || undefined;
    const conv = db.conversations.find(
      (c) => c.accountId === account.id && c.contactPhone === normalized,
    );
    const lastInboundMs = conv?.lastInboundAt ? Date.parse(conv.lastInboundAt) : NaN;
    const inside24hWindow =
      Number.isFinite(lastInboundMs) && Date.now() - lastInboundMs < CUSTOMER_SERVICE_WINDOW_MS;

    const previewText =
      mode === 'text'
        ? textBody
        : `[Template: ${templateName} (${templateLanguage})]${
            templateParams.length > 0 ? ` — ${templateParams.join(', ')}` : ''
          }`;

    if (mode === 'text' && !inside24hWindow) {
      const errorMessage =
        "Outside Meta's 24-hour customer service window. Select an approved WhatsApp template to initiate contact.";
      db.sendHistory.unshift({
        id: `hist_${crypto.randomBytes(8).toString('hex')}`,
        accountId: account.id,
        accountPhone: account.displayPhoneNumber,
        recipientPhone: normalized,
        recipientName,
        mode,
        bodyPreview: previewText,
        status: 'failed',
        errorMessage,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      results.push({
        recipientPhone: normalized,
        recipientName,
        status: 'failed',
        errorMessage,
      });
      continue;
    }

    const payload =
      mode === 'text'
        ? {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: toMetaWaId(normalized),
            type: 'text',
            text: { body: textBody },
          }
        : {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: toMetaWaId(normalized),
            type: 'template',
            template: {
              name: templateName,
              language: { code: templateLanguage },
              ...(templateParams.length > 0
                ? {
                    components: [
                      {
                        type: 'body',
                        parameters: templateParams.map((value) => ({
                          type: 'text',
                          text: value || ' ',
                        })),
                      },
                    ],
                  }
                : {}),
            },
          };

    try {
      const apiResp = await fetch(
        `${getMetaGraphBase()}/${encodeURIComponent(account.phoneNumberId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        },
      );
      const apiData = await apiResp.json().catch(() => ({}));
      const metaMessageId =
        apiResp.ok &&
        Array.isArray(apiData.messages) &&
        typeof apiData.messages[0]?.id === 'string'
          ? apiData.messages[0].id
          : undefined;

      if (!apiResp.ok || !metaMessageId) {
        const { message: errorMessage, code: errorCode } = parseMetaErrorDetails(
          apiData,
          `Meta API rejected message (HTTP ${apiResp.status}).`,
        );
        db.sendHistory.unshift({
          id: `hist_${crypto.randomBytes(8).toString('hex')}`,
          accountId: account.id,
          accountPhone: account.displayPhoneNumber,
          recipientPhone: normalized,
          recipientName,
          mode,
          bodyPreview: previewText,
          templateName: mode === 'template' ? templateName : undefined,
          templateLanguage: mode === 'template' ? templateLanguage : undefined,
          status: 'failed',
          errorMessage,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        results.push({
          recipientPhone: normalized,
          recipientName,
          status: 'failed',
          errorMessage,
          errorCode,
        });
        continue;
      }

      let targetConv = conv;
      if (!targetConv) {
        targetConv = {
          id: `conv_${crypto.randomBytes(8).toString('hex')}`,
          accountId: account.id,
          contactPhone: normalized,
          contactName: recipientName || normalized,
          unreadCount: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.conversations.unshift(targetConv);
      }
      targetConv.lastMessageText = previewText;
      targetConv.lastMessageDirection = 'outbound';
      targetConv.lastMessageAt = nowIso;
      targetConv.updatedAt = nowIso;

      db.messages.push({
        id: `msg_${crypto.randomBytes(8).toString('hex')}`,
        conversationId: targetConv.id,
        accountId: account.id,
        metaMessageId,
        direction: 'outbound',
        type: mode,
        body: previewText,
        templateName: mode === 'template' ? templateName : undefined,
        status: 'accepted',
        timestamp: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      db.sendHistory.unshift({
        id: `hist_${crypto.randomBytes(8).toString('hex')}`,
        accountId: account.id,
        accountPhone: account.displayPhoneNumber,
        recipientPhone: normalized,
        recipientName,
        mode,
        bodyPreview: previewText,
        templateName: mode === 'template' ? templateName : undefined,
        templateLanguage: mode === 'template' ? templateLanguage : undefined,
        metaMessageId,
        status: 'accepted',
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      results.push({
        recipientPhone: normalized,
        recipientName,
        status: 'accepted',
        metaMessageId,
      });
    } catch (err) {
      const errorMessage =
        err instanceof Error
          ? `Network error calling Meta API: ${err.message}`
          : 'Network error calling Meta API.';
      db.sendHistory.unshift({
        id: `hist_${crypto.randomBytes(8).toString('hex')}`,
        accountId: account.id,
        accountPhone: account.displayPhoneNumber,
        recipientPhone: normalized,
        recipientName,
        mode,
        bodyPreview: previewText,
        templateName: mode === 'template' ? templateName : undefined,
        templateLanguage: mode === 'template' ? templateLanguage : undefined,
        status: 'failed',
        errorMessage,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      results.push({
        recipientPhone: normalized,
        recipientName,
        status: 'failed',
        errorMessage,
      });
    }
  }

  if (db.sendHistory.length > 500) {
    db.sendHistory = db.sendHistory.slice(0, 500);
  }
  persistDatabase();
  res.json({ results });
});

app.get('/api/messages/history', (_req: Request, res: Response) => {
  res.json({ history: db.sendHistory });
});

// ---------------------------------------------------------------------------
// 7. Contacts CRUD + CSV Import / Export
// ---------------------------------------------------------------------------
app.get('/api/contacts', (req: Request, res: Response) => {
  const search = safeTrim(req.query.search, 120).toLowerCase();
  const contacts = db.contacts
    .filter((c) => {
      if (!search) return true;
      return (
        c.name.toLowerCase().includes(search) ||
        c.phone.toLowerCase().includes(search) ||
        (c.notes || '').toLowerCase().includes(search)
      );
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  res.json({ contacts });
});

app.post('/api/contacts', (req: Request, res: Response) => {
  const name = safeTrim(req.body?.name, 120);
  const phone = normalizePhone(req.body?.phone);
  const notes = safeTrim(req.body?.notes, 500);

  if (!name) {
    res.status(400).json({ error: 'Contact name is required.' });
    return;
  }
  if (!phone) {
    res.status(400).json({
      error: 'Enter a valid phone number with country code in E.164 format (e.g. +14155550199).',
    });
    return;
  }
  if (db.contacts.some((c) => c.phone === phone)) {
    res.status(409).json({ error: `A contact with phone number ${phone} already exists.` });
    return;
  }

  const now = new Date().toISOString();
  const contact: StoredContact = {
    id: `ct_${crypto.randomBytes(8).toString('hex')}`,
    name,
    phone,
    notes: notes || undefined,
    createdAt: now,
    updatedAt: now,
  };
  db.contacts.push(contact);

  for (const conv of db.conversations) {
    if (conv.contactPhone === phone) {
      conv.contactName = name;
    }
  }
  persistDatabase();
  res.status(201).json({ contact });
});

app.put('/api/contacts/:id', (req: Request, res: Response) => {
  const id = safeTrim(req.params.id, 128);
  if (!ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Invalid contact ID.' });
    return;
  }
  const contact = db.contacts.find((c) => c.id === id);
  if (!contact) {
    res.status(404).json({ error: 'Contact not found.' });
    return;
  }

  const name = safeTrim(req.body?.name, 120);
  const phone = normalizePhone(req.body?.phone);
  const notes = safeTrim(req.body?.notes, 500);

  if (!name) {
    res.status(400).json({ error: 'Contact name is required.' });
    return;
  }
  if (!phone) {
    res.status(400).json({
      error: 'Enter a valid phone number with country code in E.164 format (e.g. +14155550199).',
    });
    return;
  }
  if (db.contacts.some((c) => c.phone === phone && c.id !== id)) {
    res.status(409).json({ error: `Another contact already uses ${phone}.` });
    return;
  }

  contact.name = name;
  contact.phone = phone;
  contact.notes = notes || undefined;
  contact.updatedAt = new Date().toISOString();

  for (const conv of db.conversations) {
    if (conv.contactPhone === phone) {
      conv.contactName = name;
    }
  }
  persistDatabase();
  res.json({ contact });
});

app.delete('/api/contacts/:id', (req: Request, res: Response) => {
  const id = safeTrim(req.params.id, 128);
  if (!ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Invalid contact ID.' });
    return;
  }
  const idx = db.contacts.findIndex((c) => c.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'Contact not found.' });
    return;
  }
  db.contacts.splice(idx, 1);
  persistDatabase();
  res.json({ ok: true });
});

app.post('/api/contacts/import', (req: Request, res: Response) => {
  const rows: unknown[] = Array.isArray(req.body?.contacts) ? req.body.contacts.slice(0, 2000) : [];
  if (rows.length === 0) {
    res.status(400).json({ error: 'No contacts provided for import.' });
    return;
  }

  let imported = 0;
  let skippedDuplicates = 0;
  let invalidRows = 0;
  const now = new Date().toISOString();
  const existingPhones = new Set(db.contacts.map((c) => c.phone));

  for (const item of rows) {
    if (!item || typeof item !== 'object') {
      invalidRows++;
      continue;
    }
    const rec = item as Record<string, unknown>;
    const name = safeTrim(rec.name, 120);
    const phone = normalizePhone(rec.phone);
    const notes = safeTrim(rec.notes, 500);
    if (!name || !phone) {
      invalidRows++;
      continue;
    }
    if (existingPhones.has(phone)) {
      skippedDuplicates++;
      continue;
    }
    existingPhones.add(phone);
    db.contacts.push({
      id: `ct_${crypto.randomBytes(8).toString('hex')}`,
      name,
      phone,
      notes: notes || undefined,
      createdAt: now,
      updatedAt: now,
    });
    imported++;
  }

  if (imported > 0) {
    persistDatabase();
  }
  res.json({ imported, skippedDuplicates, invalidRows });
});

app.get('/api/contacts/export', (_req: Request, res: Response) => {
  const header = 'name,phone,notes';
  const lines = [...db.contacts]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(
      (c) =>
        `${neutralizeCsvCell(c.name)},${neutralizeCsvCell(c.phone, true)},${neutralizeCsvCell(
          c.notes || '',
        )}`,
    );
  const csv = [header, ...lines].join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="whatsapp-crm-contacts.csv"');
  res.status(200).send(csv);
});

app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  res.status(500).json({ error: err.message || 'Internal server error.' });
});

// ---------------------------------------------------------------------------
// Vite Middleware (dev) or Static Dist Serving (prod)
// ---------------------------------------------------------------------------
async function startServer() {
  // Allow cross-origin Meta Embedded Signup popup communication with parent window
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api')) {
      res.setHeader('Cross-Origin-Opener-Policy', 'unsafe-none');
    }
    next();
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api')) {
        res.status(404).json({
          source: 'crm_router',
          error: `API endpoint not found: ${req.method} ${req.path}`,
        });
        return;
      }
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WhatsApp CRM server listening on http://localhost:${PORT}`);
  });
}

void startServer();
