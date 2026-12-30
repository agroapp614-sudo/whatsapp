import crypto from 'node:crypto';
import cors from 'cors';
import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';
import { onRequest, type Request } from 'firebase-functions/v2/https';

const META_WEBHOOK_VERIFY_TOKEN = defineSecret('META_WEBHOOK_VERIFY_TOKEN');

const DEFAULT_DATABASE_ID = 'ai-studio-41400e78-536e-42a0-819c-ed9510340a4d';
const DEFAULT_ALLOWED_ORIGINS = [
  'https://warm-dodgerblue-chough-61.hostingersite.com',
  'https://ais-pre-u5cn2zey3gshwi5fdsmxlm-787730663370.asia-southeast1.run.app',
];

const adminApp = getApps().length > 0 ? getApps()[0] : initializeApp();
const databaseId = (process.env.FIRESTORE_DATABASE_ID || DEFAULT_DATABASE_ID).trim();
const db = getFirestore(adminApp, databaseId);

const ACCOUNTS_COLLECTION = 'whatsapp_accounts';
const CONVERSATIONS_COLLECTION = 'conversations';
const MESSAGES_COLLECTION = 'messages';

interface GraphResult {
  ok: boolean;
  status: number;
  url: string;
  data: Record<string, unknown>;
  errorCode?: number;
  errorMessage?: string;
}

interface WhatsAppAccountDoc {
  connection_type?: string;
  inbox_name?: string;
  phone_number_id: string;
  waba_id: string;
  meta_app_id?: string;
  meta_app_secret?: string;
  access_token?: string;
  webhook_verify_token?: string;
  display_phone_number?: string;
  verified_name?: string;
  quality_rating?: string;
  webhook_subscribed?: boolean;
  webhook_status?: 'pending' | 'verified';
  status?: string;
}

function getGraphVersion(): string {
  const raw = (process.env.META_GRAPH_API_VERSION || 'v21.0').trim().replace(/^\/+|\/+$/g, '');
  return /^v\d+\.\d+$/.test(raw) ? raw : 'v21.0';
}

function getPublicBaseUrl(): string {
  return (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
}

function getAllowedOrigins(): Set<string> {
  const origins = new Set<string>(DEFAULT_ALLOWED_ORIGINS);
  const envRaw = (process.env.ALLOWED_ORIGINS || '').trim();
  if (envRaw) {
    for (const part of envRaw.split(',')) {
      const cleaned = part.trim().replace(/\/+$/, '');
      if (cleaned) origins.add(cleaned);
    }
  }
  return origins;
}

const corsMiddleware = cors({
  origin(origin, callback) {
    if (!origin) {
      callback(null, true);
      return;
    }
    const normalized = origin.trim().replace(/\/+$/, '');
    if (getAllowedOrigins().has(normalized)) {
      callback(null, true);
      return;
    }
    callback(null, false);
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  maxAge: 3600,
});

function applyCors(req: Request, res: Parameters<ReturnType<typeof cors>>[1]): Promise<void> {
  return new Promise((resolve) => {
    corsMiddleware(req, res, () => resolve());
  });
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyHubSignature(
  rawBody: Buffer | undefined,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!rawBody || rawBody.length === 0) return false;
  if (!signatureHeader || !appSecret) return false;
  const trimmed = signatureHeader.trim();
  if (!trimmed.startsWith('sha256=')) return false;

  const expectedHex = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const providedHex = trimmed.slice('sha256='.length).trim().toLowerCase();
  return safeEqual(expectedHex, providedHex);
}

function isDigitsOnly(value: string): boolean {
  return /^[0-9]+$/.test(value);
}

function isSafeDocId(value: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(value);
}

function toSafeMessageDocId(rawId: string): string {
  const cleaned = rawId.trim();
  if (/^[a-zA-Z0-9_.-]{1,180}$/.test(cleaned) && !cleaned.includes('/')) {
    return cleaned;
  }
  return `msg_${crypto.createHash('sha256').update(cleaned).digest('hex').slice(0, 32)}`;
}

function normalizePhoneDigits(raw: string): string | null {
  const stripped = raw.replace(/[\s\-().+]/g, '');
  if (!/^[1-9][0-9]{6,14}$/.test(stripped)) return null;
  return stripped;
}

function readTrimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function deriveWebhookCallbackUrl(req: Request): string {
  const configured = getPublicBaseUrl();
  if (configured) {
    return configured.endsWith('/webhook') ? configured : `${configured}/webhook`;
  }

  const forwardedHost = readTrimmedString(req.headers['x-forwarded-host']).split(',')[0]?.trim();
  const host = forwardedHost || readTrimmedString(req.get('host'));
  const lowerHost = host.toLowerCase();

  if (
    host &&
    !lowerHost.includes('localhost') &&
    !lowerHost.includes('127.0.0.1') &&
    !lowerHost.includes('0.0.0.0')
  ) {
    const projectId = (process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || '').trim();
    const region = (process.env.FUNCTION_REGION || 'us-central1').trim();
    if (lowerHost.includes('cloudfunctions.net')) {
      return `https://${host}/webhook`;
    }
    if (lowerHost.includes('.a.run.app') && host.includes('-')) {
      // Cloud Run Gen2 function URLs use <function>-<hash>.a.run.app
      const baseDomain = host.replace(/^[^-]+-/, 'webhook-');
      return `https://${baseDomain}`;
    }
    if (projectId) {
      return `https://${region}-${projectId}.cloudfunctions.net/webhook`;
    }
    return `https://${host}/webhook`;
  }

  const projectId = (process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || '').trim();
  const region = (process.env.FUNCTION_REGION || 'us-central1').trim();
  return projectId
    ? `https://${region}-${projectId}.cloudfunctions.net/webhook`
    : '/webhook';
}

function statusRank(status: string): number {
  switch (status) {
    case 'received':
    case 'accepted':
      return 1;
    case 'sent':
      return 2;
    case 'delivered':
      return 3;
    case 'read':
      return 4;
    case 'failed':
      return 5;
    default:
      return 0;
  }
}

async function metaGraphRequest(
  path: string,
  options: {
    method: 'GET' | 'POST';
    accessToken: string;
    body?: Record<string, unknown>;
  },
): Promise<GraphResult> {
  const version = getGraphVersion();
  const cleanPath = path.replace(/^\/+/, '');
  const url = `https://graph.facebook.com/${version}/${cleanPath}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(url, {
      method: options.method,
      headers: {
        Authorization: `Bearer ${options.accessToken}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const rawText = await response.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }

    if (!response.ok) {
      const errObj =
        parsed.error && typeof parsed.error === 'object'
          ? (parsed.error as Record<string, unknown>)
          : {};
      const errorCode = typeof errObj.code === 'number' ? errObj.code : undefined;
      const errorMessage =
        typeof errObj.message === 'string' && errObj.message.trim()
          ? errObj.message.trim()
          : `Meta Graph API returned HTTP ${response.status}.`;
      return {
        ok: false,
        status: response.status,
        url,
        data: parsed,
        errorCode,
        errorMessage,
      };
    }

    return {
      ok: true,
      status: response.status,
      url,
      data: parsed,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'Request to Meta Graph API timed out after 15 seconds.'
        : err instanceof Error
          ? err.message
          : 'Network error contacting Meta Graph API.';
    return {
      ok: false,
      status: 502,
      url,
      data: {},
      errorMessage: msg,
    };
  } finally {
    clearTimeout(timer);
  }
}

function extractInboundMessageBody(msg: Record<string, unknown>): {
  type: string;
  body: string;
} {
  const type = readTrimmedString(msg.type) || 'unknown';
  if (type === 'text') {
    const textObj = msg.text as Record<string, unknown> | undefined;
    return { type: 'text', body: readTrimmedString(textObj?.body) || '[Empty text]' };
  }
  if (type === 'image' || type === 'video' || type === 'document' || type === 'audio') {
    const mediaObj = msg[type] as Record<string, unknown> | undefined;
    const caption = readTrimmedString(mediaObj?.caption);
    return { type, body: caption || `[${type}]` };
  }
  if (type === 'button') {
    const btnObj = msg.button as Record<string, unknown> | undefined;
    return { type: 'text', body: readTrimmedString(btnObj?.text) || '[button reply]' };
  }
  if (type === 'interactive') {
    const interObj = msg.interactive as Record<string, unknown> | undefined;
    const btnReply = interObj?.button_reply as Record<string, unknown> | undefined;
    const listReply = interObj?.list_reply as Record<string, unknown> | undefined;
    const title = readTrimmedString(btnReply?.title) || readTrimmedString(listReply?.title);
    return { type: 'text', body: title || '[interactive reply]' };
  }
  return { type: 'unknown', body: `[${type} message]` };
}

/**
 * 1) webhook (GET & POST)
 *    - GET: Verifies Meta webhook challenge against whatsapp_accounts.webhook_verify_token
 *           or META_WEBHOOK_VERIFY_TOKEN secret.
 *    - POST: Verifies X-Hub-Signature-256 against the account's meta_app_secret (when rawBody is present),
 *            deduplicates inbound messages by msg.id, upserts conversations, and updates delivery statuses.
 */
export const webhook = onRequest(
  {
    cors: false,
    secrets: [META_WEBHOOK_VERIFY_TOKEN],
    maxInstances: 10,
  },
  async (req, res) => {
    if (req.method === 'GET') {
      const mode = readTrimmedString(req.query['hub.mode']);
      const verifyToken = readTrimmedString(req.query['hub.verify_token']);
      const challenge = readTrimmedString(req.query['hub.challenge']);

      if (mode !== 'subscribe' || !verifyToken || !challenge) {
        res.status(403).type('text/plain').send('Forbidden');
        return;
      }

      try {
        let matched = false;

        // Check global META_WEBHOOK_VERIFY_TOKEN secret (constant-time)
        const globalSecret = (() => {
          try {
            return META_WEBHOOK_VERIFY_TOKEN.value().trim();
          } catch {
            return '';
          }
        })();
        if (globalSecret && safeEqual(verifyToken, globalSecret)) {
          matched = true;
        }

        // Check per-account verify tokens stored in whatsapp_accounts
        const snap = await db
          .collection(ACCOUNTS_COLLECTION)
          .where('webhook_verify_token', '==', verifyToken)
          .limit(5)
          .get();

        if (!snap.empty) {
          const batch = db.batch();
          let accountMatched = false;
          for (const docSnap of snap.docs) {
            const storedToken = readTrimmedString(docSnap.data().webhook_verify_token);
            if (storedToken && safeEqual(verifyToken, storedToken)) {
              accountMatched = true;
              batch.update(docSnap.ref, {
                webhook_status: 'verified',
                webhook_verified_at: FieldValue.serverTimestamp(),
                status: 'Connected',
                updated_at: FieldValue.serverTimestamp(),
              });
            }
          }
          if (accountMatched) {
            await batch.commit();
            matched = true;
          }
        }

        if (!matched) {
          console.warn('[webhook:GET] Verification token mismatch');
          res.status(403).type('text/plain').send('Forbidden');
          return;
        }

        res.status(200).type('text/plain').send(challenge);
        return;
      } catch (err) {
        console.error('[webhook:GET] Verification error:', err);
        res.status(500).type('text/plain').send('Internal error');
        return;
      }
    }

    if (req.method === 'POST') {
      try {
        const body = req.body as Record<string, unknown> | undefined;
        const entries = Array.isArray(body?.entry)
          ? (body.entry as Array<Record<string, unknown>>)
          : [];
        const signatureHeader = readTrimmedString(req.headers['x-hub-signature-256']);
        const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;

        for (const entry of entries) {
          const wabaId = readTrimmedString(entry.id);
          const changes = Array.isArray(entry.changes)
            ? (entry.changes as Array<Record<string, unknown>>)
            : [];

          for (const change of changes) {
            const value =
              change.value && typeof change.value === 'object'
                ? (change.value as Record<string, unknown>)
                : null;
            if (!value) continue;

            const metadata =
              value.metadata && typeof value.metadata === 'object'
                ? (value.metadata as Record<string, unknown>)
                : {};
            const phoneNumberId = readTrimmedString(metadata.phone_number_id);

            // Resolve matching account doc for signature verification & scoping
            let accountId = '';
            let accountData: WhatsAppAccountDoc | null = null;

            if (phoneNumberId && isDigitsOnly(phoneNumberId)) {
              const accSnap = await db
                .collection(ACCOUNTS_COLLECTION)
                .where('phone_number_id', '==', phoneNumberId)
                .limit(1)
                .get();
              if (!accSnap.empty) {
                accountId = accSnap.docs[0].id;
                accountData = accSnap.docs[0].data() as WhatsAppAccountDoc;
              }
            }

            if (!accountData && wabaId && isDigitsOnly(wabaId)) {
              const wabaSnap = await db
                .collection(ACCOUNTS_COLLECTION)
                .where('waba_id', '==', wabaId)
                .limit(1)
                .get();
              if (!wabaSnap.empty) {
                accountId = wabaSnap.docs[0].id;
                accountData = wabaSnap.docs[0].data() as WhatsAppAccountDoc;
              }
            }

            // Validate X-Hub-Signature-256 whenever rawBody & account meta_app_secret are present
            const appSecret = readTrimmedString(accountData?.meta_app_secret);
            if (rawBody && appSecret) {
              if (!verifyHubSignature(rawBody, signatureHeader, appSecret)) {
                console.warn(
                  `[webhook:POST] Invalid X-Hub-Signature-256 for account=${accountId || 'unknown'}; skipping event`,
                );
                continue;
              }
            }

            // Map contact display names by wa_id
            const contactNames = new Map<string, string>();
            const contacts = Array.isArray(value.contacts)
              ? (value.contacts as Array<Record<string, unknown>>)
              : [];
            for (const c of contacts) {
              const waId = readTrimmedString(c.wa_id);
              const profile = c.profile as Record<string, unknown> | undefined;
              const name = readTrimmedString(profile?.name);
              if (waId && name) contactNames.set(waId, name);
            }

            // Process inbound messages with strict deduplication by msg.id
            const inboundMessages = Array.isArray(value.messages)
              ? (value.messages as Array<Record<string, unknown>>)
              : [];
            for (const msg of inboundMessages) {
              const metaMessageId = readTrimmedString(msg.id);
              const fromRaw = readTrimmedString(msg.from);
              if (!metaMessageId || !fromRaw) continue;

              const contactDigits = normalizePhoneDigits(fromRaw) || fromRaw;
              const contactPhone = contactDigits.startsWith('+')
                ? contactDigits
                : `+${contactDigits}`;
              const contactName = contactNames.get(fromRaw) || contactPhone;
              const { type, body: messageBody } = extractInboundMessageBody(msg);

              const tsSeconds = Number(msg.timestamp);
              const msgTimestamp =
                Number.isFinite(tsSeconds) && tsSeconds > 0
                  ? Timestamp.fromMillis(tsSeconds * 1000)
                  : Timestamp.now();

              const msgDocId = toSafeMessageDocId(metaMessageId);
              const msgRef = db.collection(MESSAGES_COLLECTION).doc(msgDocId);
              const convScope = accountId || phoneNumberId || 'default';
              const convId = `${convScope}_${contactDigits.replace(/\D/g, '')}`;
              const convRef = db.collection(CONVERSATIONS_COLLECTION).doc(convId);

              await db.runTransaction(async (tx) => {
                const existingMsg = await tx.get(msgRef);
                if (existingMsg.exists) {
                  // Already ingested (duplicate webhook delivery)
                  return;
                }

                tx.set(msgRef, {
                  meta_message_id: metaMessageId,
                  account_id: accountId || null,
                  phone_number_id: phoneNumberId || null,
                  conversation_id: convId,
                  direction: 'inbound',
                  from: contactPhone,
                  type,
                  body: messageBody,
                  status: 'received',
                  timestamp: msgTimestamp,
                  created_at: FieldValue.serverTimestamp(),
                  updated_at: FieldValue.serverTimestamp(),
                });

                tx.set(
                  convRef,
                  {
                    account_id: accountId || null,
                    phone_number_id: phoneNumberId || null,
                    contact_phone: contactPhone,
                    contact_name: contactName,
                    last_message: messageBody,
                    last_message_at: msgTimestamp,
                    last_message_direction: 'inbound',
                    last_inbound_at: msgTimestamp,
                    unread_count: FieldValue.increment(1),
                    updated_at: FieldValue.serverTimestamp(),
                  },
                  { merge: true },
                );
              });
            }

            // Process delivery/read/failed status updates
            const statuses = Array.isArray(value.statuses)
              ? (value.statuses as Array<Record<string, unknown>>)
              : [];
            for (const st of statuses) {
              const metaMessageId = readTrimmedString(st.id);
              const nextStatus = readTrimmedString(st.status);
              if (
                !metaMessageId ||
                !['sent', 'delivered', 'read', 'failed'].includes(nextStatus)
              ) {
                continue;
              }

              const msgDocId = toSafeMessageDocId(metaMessageId);
              const msgRef = db.collection(MESSAGES_COLLECTION).doc(msgDocId);
              const snap = await msgRef.get();
              if (!snap.exists) continue;

              const currentStatus = readTrimmedString(snap.data()?.status);
              if (currentStatus && statusRank(nextStatus) < statusRank(currentStatus)) {
                continue;
              }

              const errList = Array.isArray(st.errors)
                ? (st.errors as Array<Record<string, unknown>>)
                : [];
              const firstErr = errList[0];
              const errorMessage = firstErr
                ? readTrimmedString(firstErr.title) || readTrimmedString(firstErr.message)
                : '';

              const updatePayload: Record<string, unknown> = {
                status: nextStatus,
                updated_at: FieldValue.serverTimestamp(),
              };
              if (nextStatus === 'failed' && errorMessage) {
                updatePayload.error_message = errorMessage;
              }

              await msgRef.update(updatePayload);
            }
          }
        }
      } catch (err) {
        console.error('[webhook:POST] Processing error:', err);
      }

      // Always return 200 to prevent retry storms from Meta
      res.status(200).json({ ok: true });
      return;
    }

    res.status(405).json({ error: 'Method not allowed' });
  },
);

/**
 * 2) manualConnect (POST)
 *    Validates credentials directly against official Meta Graph API before saving.
 *    Keeps access_token and meta_app_secret strictly server-side in whatsapp_accounts.
 */
export const manualConnect = onRequest(
  {
    cors: false,
    maxInstances: 10,
  },
  async (req, res) => {
    await applyCors(req, res);

    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed. Use POST.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;

    const inboxName = readTrimmedString(body.inbox_name ?? body.inboxName).slice(0, 120);
    const phoneNumberId = readTrimmedString(body.phone_number_id ?? body.phoneNumberId);
    const wabaId = readTrimmedString(body.waba_id ?? body.wabaId);
    const accessToken = readTrimmedString(body.access_token ?? body.accessToken);
    const metaAppId = readTrimmedString(body.meta_app_id ?? body.metaAppId);
    const metaAppSecret = readTrimmedString(body.meta_app_secret ?? body.metaAppSecret);

    if (!phoneNumberId || !isDigitsOnly(phoneNumberId)) {
      res
        .status(400)
        .json({ error: 'Phone Number ID is required and must contain digits only.' });
      return;
    }
    if (!wabaId || !isDigitsOnly(wabaId)) {
      res.status(400).json({
        error: 'Business Account ID (WABA ID) is required and must contain digits only.',
      });
      return;
    }
    if (!accessToken) {
      res.status(400).json({ error: 'Meta Access Token is required.' });
      return;
    }
    if (metaAppId && !isDigitsOnly(metaAppId)) {
      res.status(400).json({ error: 'Meta App ID must contain digits only when provided.' });
      return;
    }
    if (!metaAppSecret) {
      res.status(400).json({ error: 'Meta App Secret is required.' });
      return;
    }

    // Step 1: Validate Phone Number ID via Meta Graph API
    const phoneLookup = await metaGraphRequest(
      `${phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`,
      { method: 'GET', accessToken },
    );
    if (!phoneLookup.ok) {
      console.warn(
        `[manualConnect] Meta phone lookup failed | status=${phoneLookup.status} | code=${phoneLookup.errorCode ?? 'none'} | message=${phoneLookup.errorMessage}`,
      );
      const clientStatus =
        phoneLookup.status >= 400 && phoneLookup.status < 500 ? phoneLookup.status : 502;
      res.status(clientStatus).json({
        error: `Meta Graph API rejected Phone Number ID lookup${phoneLookup.errorCode ? ` (code ${phoneLookup.errorCode})` : ''}: ${phoneLookup.errorMessage}`,
        metaStatus: phoneLookup.status,
        metaErrorCode: phoneLookup.errorCode,
      });
      return;
    }

    // Step 2: Confirm Phone Number ID belongs to the specified WABA ID
    const wabaLookup = await metaGraphRequest(`${wabaId}/phone_numbers`, {
      method: 'GET',
      accessToken,
    });
    if (!wabaLookup.ok) {
      console.warn(
        `[manualConnect] Meta WABA lookup failed | status=${wabaLookup.status} | code=${wabaLookup.errorCode ?? 'none'} | message=${wabaLookup.errorMessage}`,
      );
      const clientStatus =
        wabaLookup.status >= 400 && wabaLookup.status < 500 ? wabaLookup.status : 502;
      res.status(clientStatus).json({
        error: `Meta Graph API rejected WABA phone_numbers check${wabaLookup.errorCode ? ` (code ${wabaLookup.errorCode})` : ''}: ${wabaLookup.errorMessage}`,
        metaStatus: wabaLookup.status,
        metaErrorCode: wabaLookup.errorCode,
      });
      return;
    }

    const phoneList = Array.isArray(wabaLookup.data.data)
      ? (wabaLookup.data.data as Array<Record<string, unknown>>)
      : [];
    const ownsPhone = phoneList.some((entry) => readTrimmedString(entry.id) === phoneNumberId);
    if (!ownsPhone) {
      console.warn(
        `[manualConnect] Ownership mismatch | phoneNumberId=${phoneNumberId} | wabaId=${wabaId}`,
      );
      res.status(400).json({
        error: `Phone Number ID ${phoneNumberId} was not found under WABA ID ${wabaId}. Verify both IDs match the same WhatsApp Business Account in Meta Developer Dashboard.`,
      });
      return;
    }

    const displayPhoneNumber =
      readTrimmedString(phoneLookup.data.display_phone_number) || phoneNumberId;
    const verifiedName = readTrimmedString(phoneLookup.data.verified_name) || '';
    const qualityRating = readTrimmedString(phoneLookup.data.quality_rating) || '';
    const verifyToken = `crm_wh_${crypto.randomBytes(16).toString('hex')}`;
    const accountId = `wa_manual_${phoneNumberId}`;

    try {
      await db.collection(ACCOUNTS_COLLECTION).doc(accountId).set(
        {
          connection_type: 'manual',
          inbox_name: inboxName || verifiedName || displayPhoneNumber,
          phone_number_id: phoneNumberId,
          waba_id: wabaId,
          meta_app_id: metaAppId || null,
          meta_app_secret: metaAppSecret,
          access_token: accessToken,
          webhook_verify_token: verifyToken,
          display_phone_number: displayPhoneNumber,
          verified_name: verifiedName || null,
          quality_rating: qualityRating || null,
          webhook_subscribed: false,
          webhook_status: 'pending',
          status: 'Webhook Setup Pending',
          last_error: null,
          last_verified_at: FieldValue.serverTimestamp(),
          updated_at: FieldValue.serverTimestamp(),
          created_at: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      const callbackUrl = deriveWebhookCallbackUrl(req);
      res.status(200).json({
        accountId,
        callbackUrl,
        verifyToken,
        displayPhoneNumber,
        verifiedName: verifiedName || undefined,
        inboxName: inboxName || verifiedName || displayPhoneNumber,
        status: 'Webhook Setup Pending',
      });
    } catch (err) {
      console.error('[manualConnect] Firestore save failed:', err);
      res.status(500).json({ error: 'Failed to save WhatsApp account in Firestore.' });
    }
  },
);

/**
 * 3) verifyWebhook (POST)
 *    Subscribes the WABA app via Meta Graph API and checks whether Meta has completed
 *    the GET webhook challenge verification.
 */
export const verifyWebhook = onRequest(
  {
    cors: false,
    maxInstances: 10,
  },
  async (req, res) => {
    await applyCors(req, res);

    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed. Use POST.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const accountId = readTrimmedString(body.accountId ?? body.account_id);
    if (!accountId || !isSafeDocId(accountId)) {
      res.status(400).json({ error: 'A valid accountId is required.' });
      return;
    }

    try {
      const ref = db.collection(ACCOUNTS_COLLECTION).doc(accountId);
      const snap = await ref.get();
      if (!snap.exists) {
        res.status(404).json({ error: `WhatsApp account "${accountId}" was not found.` });
        return;
      }

      const account = snap.data() as WhatsAppAccountDoc;
      const wabaId = readTrimmedString(account.waba_id);
      const accessToken = readTrimmedString(account.access_token);
      if (!wabaId || !accessToken) {
        res.status(400).json({
          error: 'Stored account is missing WABA ID or server-side access token. Reconnect manually.',
        });
        return;
      }

      const subResult = await metaGraphRequest(`${wabaId}/subscribed_apps`, {
        method: 'POST',
        accessToken,
      });

      const subscribed = subResult.ok;
      const webhookVerified = account.webhook_status === 'verified';
      const nextStatus =
        subscribed && webhookVerified ? 'Connected' : 'Webhook Setup Pending';

      await ref.update({
        webhook_subscribed: subscribed,
        status: nextStatus,
        last_error: subResult.ok ? null : subResult.errorMessage || 'Subscription failed',
        last_verified_at: FieldValue.serverTimestamp(),
        updated_at: FieldValue.serverTimestamp(),
      });

      if (!subscribed) {
        res.status(200).json({
          subscribed: false,
          webhookVerified,
          status: nextStatus,
          message: `Meta rejected WABA webhook subscription${subResult.errorCode ? ` (code ${subResult.errorCode})` : ''}: ${subResult.errorMessage}`,
        });
        return;
      }

      const message = webhookVerified
        ? 'WABA subscribed and webhook challenge verified. Account is Connected.'
        : 'WABA app subscribed successfully, but Meta has not completed the webhook GET challenge yet. Paste the Callback URL and Verify Token in Meta Developer Dashboard, click Verify and Save, then retry.';

      res.status(200).json({
        subscribed: true,
        webhookVerified,
        status: nextStatus,
        message,
      });
    } catch (err) {
      console.error('[verifyWebhook] Error:', err);
      res.status(500).json({ error: 'Unable to verify webhook status.' });
    }
  },
);

/**
 * 4) sendMessage (POST)
 *    Sends an outbound text message via Meta Cloud API using server-side credentials
 *    and persists the record in Firestore messages + conversations.
 */
export const sendMessage = onRequest(
  {
    cors: false,
    maxInstances: 10,
  },
  async (req, res) => {
    await applyCors(req, res);

    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed. Use POST.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const accountId = readTrimmedString(body.accountId ?? body.account_id);
    const toRaw = readTrimmedString(body.to);
    const text = readTrimmedString(body.text);

    if (!accountId || !isSafeDocId(accountId)) {
      res.status(400).json({ error: 'A valid accountId is required.' });
      return;
    }
    const toDigits = normalizePhoneDigits(toRaw);
    if (!toDigits) {
      res.status(400).json({
        error: 'Recipient phone number must be a valid international E.164 number (7-15 digits).',
      });
      return;
    }
    if (!text) {
      res.status(400).json({ error: 'Message text cannot be empty.' });
      return;
    }
    if (text.length > 4096) {
      res.status(400).json({ error: 'Message text cannot exceed 4,096 characters.' });
      return;
    }

    try {
      const accSnap = await db.collection(ACCOUNTS_COLLECTION).doc(accountId).get();
      if (!accSnap.exists) {
        res.status(404).json({ error: `WhatsApp account "${accountId}" was not found.` });
        return;
      }

      const account = accSnap.data() as WhatsAppAccountDoc;
      const phoneNumberId = readTrimmedString(account.phone_number_id);
      const accessToken = readTrimmedString(account.access_token);
      if (!phoneNumberId || !accessToken) {
        res.status(400).json({
          error: 'Stored account is missing Phone Number ID or access token.',
        });
        return;
      }

      const sendResult = await metaGraphRequest(`${phoneNumberId}/messages`, {
        method: 'POST',
        accessToken,
        body: {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: toDigits,
          type: 'text',
          text: {
            preview_url: false,
            body: text,
          },
        },
      });

      if (!sendResult.ok) {
        console.warn(
          `[sendMessage] Meta send failed | status=${sendResult.status} | code=${sendResult.errorCode ?? 'none'} | message=${sendResult.errorMessage}`,
        );
        const clientStatus =
          sendResult.status >= 400 && sendResult.status < 500 ? sendResult.status : 502;
        res.status(clientStatus).json({
          ok: false,
          error: `Meta Cloud API rejected message${sendResult.errorCode ? ` (code ${sendResult.errorCode})` : ''}: ${sendResult.errorMessage}`,
        });
        return;
      }

      const messagesArr = Array.isArray(sendResult.data.messages)
        ? (sendResult.data.messages as Array<Record<string, unknown>>)
        : [];
      const messageId = readTrimmedString(messagesArr[0]?.id) || `out_${Date.now()}`;
      const contactPhone = `+${toDigits}`;
      const convId = `${accountId}_${toDigits}`;
      const now = Timestamp.now();

      await db
        .collection(MESSAGES_COLLECTION)
        .doc(toSafeMessageDocId(messageId))
        .set({
          meta_message_id: messageId,
          account_id: accountId,
          phone_number_id: phoneNumberId,
          conversation_id: convId,
          direction: 'outbound',
          to: contactPhone,
          type: 'text',
          body: text,
          status: 'sent',
          timestamp: now,
          created_at: FieldValue.serverTimestamp(),
          updated_at: FieldValue.serverTimestamp(),
        });

      await db
        .collection(CONVERSATIONS_COLLECTION)
        .doc(convId)
        .set(
          {
            account_id: accountId,
            phone_number_id: phoneNumberId,
            contact_phone: contactPhone,
            last_message: text,
            last_message_at: now,
            last_message_direction: 'outbound',
            updated_at: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );

      res.status(200).json({ ok: true, messageId });
    } catch (err) {
      console.error('[sendMessage] Error:', err);
      res.status(500).json({ ok: false, error: 'Failed to send message.' });
    }
  },
);

// ---------------------------------------------------------------------------
// Read-only Dashboard & CRM list endpoints (server-side Admin SDK; secrets stripped)
// ---------------------------------------------------------------------------

const CONTACTS_COLLECTION = 'contacts';
const WINDOW_MS = 24 * 60 * 60 * 1000;

type NormalizedAccountStatus =
  | 'not_connected'
  | 'configuration_required'
  | 'authorizing'
  | 'waiting_verification'
  | 'registration_pending'
  | 'webhook_pending'
  | 'connected'
  | 'failed'
  | 'disconnected';

function normalizeAccountStatus(raw: unknown): NormalizedAccountStatus {
  const value = readTrimmedString(raw).toLowerCase();
  switch (value) {
    case 'connected':
      return 'connected';
    case 'webhook setup pending':
    case 'webhook_pending':
      return 'webhook_pending';
    case 'registration pending':
    case 'registration_pending':
    case 'pending':
      return 'registration_pending';
    case 'waiting for phone verification':
    case 'waiting_verification':
      return 'waiting_verification';
    case 'authorizing':
      return 'authorizing';
    case 'connection failed':
    case 'failed':
    case 'error':
      return 'failed';
    case 'disconnected':
    case 'not_connected':
    case 'not connected':
      return 'not_connected';
    case 'configuration_required':
    case 'configuration required':
      return 'configuration_required';
    default:
      return 'webhook_pending';
  }
}

function toIsoString(value: unknown, fallback = new Date(0).toISOString()): string {
  if (!value) return fallback;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? fallback : new Date(parsed).toISOString();
  }
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    const fn = (value as { toDate?: () => Date }).toDate;
    if (typeof fn === 'function') {
      try {
        return fn.call(value).toISOString();
      } catch {
        return fallback;
      }
    }
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return fallback;
}

function toPublicAccount(id: string, data: Record<string, unknown>) {
  // Never include access_token, meta_app_secret, or webhook_verify_token in responses.
  const hasToken = readTrimmedString(data.access_token).length > 0;
  const hasSecret = readTrimmedString(data.meta_app_secret).length > 0;
  const phoneNumberId = readTrimmedString(data.phone_number_id || data.phoneNumberId);
  const wabaId = readTrimmedString(data.waba_id || data.wabaId);
  const displayPhoneNumber =
    readTrimmedString(data.display_phone_number || data.displayPhoneNumber) || phoneNumberId;
  const verifiedName = readTrimmedString(data.verified_name || data.verifiedName) || undefined;
  const inboxName = readTrimmedString(data.inbox_name || data.inboxName) || undefined;
  const connectionType =
    readTrimmedString(data.connection_type || data.connectionType) === 'manual'
      ? 'manual'
      : 'embedded_signup';
  const webhookStatus: 'pending' | 'verified' =
    readTrimmedString(data.webhook_status || data.webhookStatus) === 'verified'
      ? 'verified'
      : 'pending';
  const updatedAt = toIsoString(data.updated_at || data.updatedAt, new Date().toISOString());
  const createdAt = toIsoString(data.created_at || data.createdAt, updatedAt);

  return {
    id,
    connectionType,
    inboxName,
    metaAppId: readTrimmedString(data.meta_app_id || data.metaAppId) || undefined,
    businessPortfolioId:
      readTrimmedString(data.business_portfolio_id || data.businessPortfolioId) || undefined,
    businessPortfolioName:
      readTrimmedString(data.business_portfolio_name || data.businessPortfolioName) || undefined,
    wabaId,
    wabaName:
      readTrimmedString(data.waba_name || data.wabaName) ||
      inboxName ||
      verifiedName ||
      displayPhoneNumber,
    phoneNumberId,
    displayPhoneNumber,
    verifiedName,
    onboardingMode:
      readTrimmedString(data.onboarding_mode || data.onboardingMode) === 'coexistence'
        ? 'coexistence'
        : 'new_number',
    status: normalizeAccountStatus(data.status),
    webhookSubscribed: Boolean(data.webhook_subscribed ?? data.webhookSubscribed),
    webhookStatus,
    webhookVerifiedAt:
      data.webhook_verified_at || data.webhookVerifiedAt
        ? toIsoString(data.webhook_verified_at || data.webhookVerifiedAt)
        : undefined,
    qualityRating: readTrimmedString(data.quality_rating || data.qualityRating) || undefined,
    tokenRef: readTrimmedString(data.token_ref || data.tokenRef) || `fn_${id.slice(-8)}`,
    hasServerToken: hasToken,
    hasAppSecret: hasSecret,
    tokenSource: hasToken
      ? connectionType === 'manual'
        ? 'manual_credentials'
        : 'embedded_signup'
      : 'missing',
    lastError: readTrimmedString(data.last_error || data.lastError) || undefined,
    lastVerifiedAt:
      data.last_verified_at || data.lastVerifiedAt
        ? toIsoString(data.last_verified_at || data.lastVerifiedAt)
        : undefined,
    createdAt,
    updatedAt,
  };
}

function toPublicConversation(
  id: string,
  data: Record<string, unknown>,
  accountPhoneMap: Map<string, string>,
) {
  const accountId = readTrimmedString(data.account_id || data.accountId);
  const contactPhone = readTrimmedString(data.contact_phone || data.contactPhone);
  const lastInboundIso =
    data.last_inbound_at || data.lastInboundAt
      ? toIsoString(data.last_inbound_at || data.lastInboundAt)
      : undefined;
  const lastMessageIso =
    data.last_message_at || data.lastMessageAt
      ? toIsoString(data.last_message_at || data.lastMessageAt)
      : undefined;
  const updatedAt = toIsoString(data.updated_at || data.updatedAt, lastMessageIso);
  const createdAt = toIsoString(data.created_at || data.createdAt, updatedAt);

  let windowOpen = false;
  let windowExpiresAt: string | null = null;
  if (lastInboundIso) {
    const expiresMs = Date.parse(lastInboundIso) + WINDOW_MS;
    if (Number.isFinite(expiresMs)) {
      windowExpiresAt = new Date(expiresMs).toISOString();
      windowOpen = expiresMs > Date.now();
    }
  }

  return {
    id,
    accountId,
    accountPhone: accountPhoneMap.get(accountId),
    contactPhone,
    contactName: readTrimmedString(data.contact_name || data.contactName) || contactPhone || 'Contact',
    lastMessageText:
      readTrimmedString(data.last_message || data.lastMessageText) || undefined,
    lastMessageDirection:
      readTrimmedString(data.last_message_direction || data.lastMessageDirection) === 'outbound'
        ? 'outbound'
        : readTrimmedString(data.last_message_direction || data.lastMessageDirection) === 'inbound'
          ? 'inbound'
          : undefined,
    lastMessageAt: lastMessageIso,
    lastInboundAt: lastInboundIso,
    unreadCount: Math.max(0, Number(data.unread_count ?? data.unreadCount ?? 0) || 0),
    windowOpen,
    windowExpiresAt,
    createdAt,
    updatedAt,
  };
}

function handleCorsGet(req: Request, res: Parameters<ReturnType<typeof cors>>[1]): boolean {
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return false;
  }
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed. Use GET.' });
    return false;
  }
  return true;
}

/**
 * 5) configStatus (GET)
 *    Returns non-secret integration readiness metadata for Dashboard/Settings.
 */
export const configStatus = onRequest(
  {
    cors: false,
    secrets: [META_WEBHOOK_VERIFY_TOKEN],
    maxInstances: 10,
  },
  async (req, res) => {
    await applyCors(req, res);
    if (!handleCorsGet(req, res)) return;

    try {
      const metaAppId = (process.env.META_APP_ID || '').trim() || null;
      const metaConfigId = (process.env.META_CONFIG_ID || '').trim() || null;
      const hasAppSecretEnv = Boolean((process.env.META_APP_SECRET || '').trim());
      const hasSystemTokenEnv = Boolean((process.env.META_ACCESS_TOKEN || '').trim());
      const hasWebhookVerifySecret = (() => {
        try {
          return Boolean(META_WEBHOOK_VERIFY_TOKEN.value().trim());
        } catch {
          return false;
        }
      })();

      const accSnap = await db.collection(ACCOUNTS_COLLECTION).limit(20).get();
      let hasManualAppSecret = false;
      let hasManualVerifyToken = false;
      let webhookLastVerifiedAt: string | null = null;

      for (const docSnap of accSnap.docs) {
        const d = docSnap.data();
        if (readTrimmedString(d.meta_app_secret)) hasManualAppSecret = true;
        if (readTrimmedString(d.webhook_verify_token)) hasManualVerifyToken = true;
        if (d.webhook_verified_at) {
          const iso = toIsoString(d.webhook_verified_at, '');
          if (iso && (!webhookLastVerifiedAt || iso > webhookLastVerifiedAt)) {
            webhookLastVerifiedAt = iso;
          }
        }
      }

      const appSecretConfigured = hasAppSecretEnv || hasManualAppSecret;
      const webhookVerifyConfigured = hasWebhookVerifySecret || hasManualVerifyToken;

      const missingEnvVars: string[] = [];
      if (!metaAppId) missingEnvVars.push('META_APP_ID');
      if (!hasAppSecretEnv) missingEnvVars.push('META_APP_SECRET');
      if (!metaConfigId) missingEnvVars.push('META_CONFIG_ID');
      if (!hasWebhookVerifySecret) missingEnvVars.push('META_WEBHOOK_VERIFY_TOKEN');

      const projectId = (
        process.env.GCLOUD_PROJECT ||
        process.env.GOOGLE_CLOUD_PROJECT ||
        'gen-lang-client-0196247588'
      ).trim();

      res.status(200).json({
        metaAppId,
        metaConfigId,
        graphApiVersion: getGraphVersion(),
        embeddedSignupVersion: 'v4',
        webhookCallbackUrl: deriveWebhookCallbackUrl(req),
        webhookFields: ['messages'],
        configured: {
          appId: Boolean(metaAppId),
          appSecret: appSecretConfigured,
          configId: Boolean(metaConfigId),
          webhookVerify: webhookVerifyConfigured,
          systemAccessToken: hasSystemTokenEnv,
        },
        webhookVerifyEnvSource: hasWebhookVerifySecret ? 'META_WEBHOOK_VERIFY_TOKEN' : 'missing',
        missingEnvVars,
        embeddedSignupReady: Boolean(metaAppId && metaConfigId && hasAppSecretEnv && hasWebhookVerifySecret),
        webhooksReady: webhookVerifyConfigured,
        webhookLastVerifiedAt,
        webhookLastEventAt: null,
        firebase: {
          projectId,
          firestoreDatabaseId: databaseId,
          configured: true,
        },
        storageNotice:
          'Account credentials are stored server-side in Firestore (whatsapp_accounts) and accessible only via Firebase Cloud Functions Admin SDK.',
      });
    } catch (err) {
      console.error('[configStatus] Error:', err);
      res.status(500).json({ error: 'Unable to load integration configuration status.' });
    }
  },
);

/**
 * 6) dashboardSummary (GET)
 *    Computes live CRM KPIs and recent conversations from Firestore.
 */
export const dashboardSummary = onRequest(
  {
    cors: false,
    maxInstances: 10,
  },
  async (req, res) => {
    await applyCors(req, res);
    if (!handleCorsGet(req, res)) return;

    try {
      const [accSnap, contactsCountSnap, convSnap, msgSnap] = await Promise.all([
        db.collection(ACCOUNTS_COLLECTION).get(),
        db.collection(CONTACTS_COLLECTION).count().get().catch(() => null),
        db.collection(CONVERSATIONS_COLLECTION).limit(50).get(),
        db.collection(MESSAGES_COLLECTION).select('direction').limit(1000).get(),
      ]);

      const accountPhoneMap = new Map<string, string>();
      const statuses: NormalizedAccountStatus[] = [];
      let connectedAccounts = 0;

      for (const docSnap of accSnap.docs) {
        const d = docSnap.data();
        const normalized = normalizeAccountStatus(d.status);
        statuses.push(normalized);
        if (normalized === 'connected') connectedAccounts += 1;
        const phone = readTrimmedString(d.display_phone_number || d.phone_number_id);
        if (phone) accountPhoneMap.set(docSnap.id, phone);
      }

      let messagesSent = 0;
      let messagesReceived = 0;
      for (const docSnap of msgSnap.docs) {
        const dir = readTrimmedString(docSnap.data().direction);
        if (dir === 'outbound') messagesSent += 1;
        else if (dir === 'inbound') messagesReceived += 1;
      }

      const recentConversations = convSnap.docs
        .map((docSnap) => toPublicConversation(docSnap.id, docSnap.data(), accountPhoneMap))
        .sort((a, b) =>
          (b.lastMessageAt || b.updatedAt).localeCompare(a.lastMessageAt || a.updatedAt),
        )
        .slice(0, 5);

      let connectionStatus: NormalizedAccountStatus = 'not_connected';
      if (statuses.includes('connected')) connectionStatus = 'connected';
      else if (statuses.includes('webhook_pending')) connectionStatus = 'webhook_pending';
      else if (statuses.includes('registration_pending'))
        connectionStatus = 'registration_pending';
      else if (statuses.includes('waiting_verification'))
        connectionStatus = 'waiting_verification';
      else if (statuses.includes('failed')) connectionStatus = 'failed';
      else if (accSnap.empty) connectionStatus = 'not_connected';

      res.status(200).json({
        connectedAccounts,
        totalAccounts: accSnap.size,
        totalContacts: contactsCountSnap ? contactsCountSnap.data().count : 0,
        messagesSent,
        messagesReceived,
        connectionStatus,
        recentConversations,
      });
    } catch (err) {
      console.error('[dashboardSummary] Error:', err);
      res.status(500).json({ error: 'Unable to load dashboard summary.' });
    }
  },
);

/**
 * 7) listAccounts (GET)
 *    Returns sanitized WhatsApp account records (NEVER returns tokens or secrets).
 */
export const listAccounts = onRequest(
  {
    cors: false,
    maxInstances: 10,
  },
  async (req, res) => {
    await applyCors(req, res);
    if (!handleCorsGet(req, res)) return;

    try {
      const snap = await db.collection(ACCOUNTS_COLLECTION).get();
      const accounts = snap.docs
        .map((docSnap) => toPublicAccount(docSnap.id, docSnap.data()))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      res.status(200).json({ accounts });
    } catch (err) {
      console.error('[listAccounts] Error:', err);
      res.status(500).json({ error: 'Unable to load WhatsApp accounts.' });
    }
  },
);

/**
 * 8) listContacts (GET)
 *    Returns saved CRM contacts from Firestore (supports optional ?search= query).
 */
export const listContacts = onRequest(
  {
    cors: false,
    maxInstances: 10,
  },
  async (req, res) => {
    await applyCors(req, res);
    if (!handleCorsGet(req, res)) return;

    try {
      const search = readTrimmedString(req.query.search).toLowerCase();
      const snap = await db.collection(CONTACTS_COLLECTION).limit(500).get();
      let contacts = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        const updatedAt = toIsoString(d.updated_at || d.updatedAt, new Date().toISOString());
        return {
          id: docSnap.id,
          name: readTrimmedString(d.name) || readTrimmedString(d.phone) || 'Contact',
          phone: readTrimmedString(d.phone),
          notes: readTrimmedString(d.notes) || undefined,
          createdAt: toIsoString(d.created_at || d.createdAt, updatedAt),
          updatedAt,
        };
      });

      if (search) {
        contacts = contacts.filter(
          (c) =>
            c.name.toLowerCase().includes(search) ||
            c.phone.toLowerCase().includes(search) ||
            (c.notes || '').toLowerCase().includes(search),
        );
      }

      contacts.sort((a, b) => a.name.localeCompare(b.name));
      res.status(200).json({ contacts });
    } catch (err) {
      console.error('[listContacts] Error:', err);
      res.status(500).json({ error: 'Unable to load contacts.' });
    }
  },
);

/**
 * 9) listConversations (GET)
 *    Returns inbox conversations from Firestore (supports optional ?search= query).
 */
export const listConversations = onRequest(
  {
    cors: false,
    maxInstances: 10,
  },
  async (req, res) => {
    await applyCors(req, res);
    if (!handleCorsGet(req, res)) return;

    try {
      const search = readTrimmedString(req.query.search).toLowerCase();
      const [accSnap, convSnap] = await Promise.all([
        db.collection(ACCOUNTS_COLLECTION).get(),
        db.collection(CONVERSATIONS_COLLECTION).limit(200).get(),
      ]);

      const accountPhoneMap = new Map<string, string>();
      for (const docSnap of accSnap.docs) {
        const d = docSnap.data();
        const phone = readTrimmedString(d.display_phone_number || d.phone_number_id);
        if (phone) accountPhoneMap.set(docSnap.id, phone);
      }

      let conversations = convSnap.docs.map((docSnap) =>
        toPublicConversation(docSnap.id, docSnap.data(), accountPhoneMap),
      );

      if (search) {
        conversations = conversations.filter(
          (c) =>
            c.contactName.toLowerCase().includes(search) ||
            c.contactPhone.toLowerCase().includes(search) ||
            (c.lastMessageText || '').toLowerCase().includes(search),
        );
      }

      conversations.sort((a, b) =>
        (b.lastMessageAt || b.updatedAt).localeCompare(a.lastMessageAt || a.updatedAt),
      );

      res.status(200).json({ conversations });
    } catch (err) {
      console.error('[listConversations] Error:', err);
      res.status(500).json({ error: 'Unable to load conversations.' });
    }
  },
);

/**
 * 10) messageHistory (GET)
 *     Returns recent outbound message send history from Firestore messages collection.
 */
export const messageHistory = onRequest(
  {
    cors: false,
    maxInstances: 10,
  },
  async (req, res) => {
    await applyCors(req, res);
    if (!handleCorsGet(req, res)) return;

    try {
      const [accSnap, msgSnap] = await Promise.all([
        db.collection(ACCOUNTS_COLLECTION).get(),
        db
          .collection(MESSAGES_COLLECTION)
          .where('direction', '==', 'outbound')
          .limit(200)
          .get(),
      ]);

      const accountPhoneMap = new Map<string, string>();
      for (const docSnap of accSnap.docs) {
        const d = docSnap.data();
        const phone = readTrimmedString(d.display_phone_number || d.phone_number_id);
        if (phone) accountPhoneMap.set(docSnap.id, phone);
      }

      const history = msgSnap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          const accountId = readTrimmedString(d.account_id || d.accountId);
          const createdAt = toIsoString(
            d.created_at || d.timestamp || d.createdAt,
            new Date(0).toISOString(),
          );
          const rawStatus = readTrimmedString(d.status).toLowerCase();
          const status: 'accepted' | 'sent' | 'delivered' | 'read' | 'failed' =
            rawStatus === 'sent' ||
            rawStatus === 'delivered' ||
            rawStatus === 'read' ||
            rawStatus === 'failed'
              ? rawStatus
              : 'accepted';
          return {
            id: docSnap.id,
            accountId,
            accountPhone: accountPhoneMap.get(accountId) || '',
            recipientPhone: readTrimmedString(d.to || d.recipientPhone),
            mode: readTrimmedString(d.type) === 'template' ? ('template' as const) : ('text' as const),
            bodyPreview: readTrimmedString(d.body || d.bodyPreview).slice(0, 160),
            templateName: readTrimmedString(d.template_name || d.templateName) || undefined,
            metaMessageId: readTrimmedString(d.meta_message_id || d.metaMessageId) || undefined,
            status,
            errorMessage: readTrimmedString(d.error_message || d.errorMessage) || undefined,
            createdAt,
            updatedAt: toIsoString(d.updated_at || d.updatedAt, createdAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      res.status(200).json({ history });
    } catch (err) {
      console.error('[messageHistory] Error:', err);
      res.status(500).json({ error: 'Unable to load message history.' });
    }
  },
);

