import type {
  ApprovedTemplate,
  ConfigStatus,
  Contact,
  Conversation,
  CreateTemplatePayload,
  DashboardSummary,
  EmbeddedSignupStartResponse,
  ManualConnectPayload,
  ManualConnectResponse,
  ManualVerifyWebhookResponse,
  ManualWebhookSetupResponse,
  Message,
  MetaTemplate,
  OnboardingMode,
  SaveTemplateDraftPayload,
  SendHistoryItem,
  SendResultItem,
  WhatsAppAccount,
} from '../types';
import { normalizeAccountStatus } from './format';

const rawApiBase =
  typeof import.meta.env?.VITE_API_BASE_URL === 'string'
    ? import.meta.env.VITE_API_BASE_URL.trim()
    : '';

const trimEnvUrl = (value: unknown): string =>
  typeof value === 'string' ? value.trim().replace(/\/+$/, '') : '';

// Public external backend base URL (optional). Empty string falls back to same-origin.
export const API_BASE_URL = trimEnvUrl(rawApiBase);

// Optional Firebase Cloud Functions v2 HTTPS endpoints (public URLs only, no secrets).
export const FUNCTIONS_BASE_URL = trimEnvUrl(import.meta.env?.VITE_FUNCTIONS_BASE_URL);
const resolveFnUrl = (override: unknown, fnName: string): string => {
  const cleaned = trimEnvUrl(override);
  if (cleaned) return cleaned;
  return FUNCTIONS_BASE_URL ? `${FUNCTIONS_BASE_URL}/${fnName}` : '';
};

export const FN_MANUAL_CONNECT = resolveFnUrl(
  import.meta.env?.VITE_FN_MANUAL_CONNECT,
  'manualConnect',
);
export const FN_VERIFY_WEBHOOK = resolveFnUrl(
  import.meta.env?.VITE_FN_VERIFY_WEBHOOK,
  'verifyWebhook',
);
export const FN_SEND_MESSAGE = resolveFnUrl(
  import.meta.env?.VITE_FN_SEND_MESSAGE,
  'sendMessage',
);
export const FN_CONFIG_STATUS = resolveFnUrl(
  import.meta.env?.VITE_FN_CONFIG_STATUS,
  'configStatus',
);
export const FN_DASHBOARD_SUMMARY = resolveFnUrl(
  import.meta.env?.VITE_FN_DASHBOARD_SUMMARY,
  'dashboardSummary',
);
export const FN_ACCOUNTS = resolveFnUrl(import.meta.env?.VITE_FN_ACCOUNTS, 'listAccounts');
export const FN_CONTACTS = resolveFnUrl(import.meta.env?.VITE_FN_CONTACTS, 'listContacts');
export const FN_CONVERSATIONS = resolveFnUrl(
  import.meta.env?.VITE_FN_CONVERSATIONS,
  'listConversations',
);
export const FN_MESSAGE_HISTORY = resolveFnUrl(
  import.meta.env?.VITE_FN_MESSAGE_HISTORY,
  'messageHistory',
);
export const WEBHOOK_URL_OVERRIDE = trimEnvUrl(import.meta.env?.VITE_WEBHOOK_URL);

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

export function getBackendOrigin(): string {
  if (API_BASE_URL) {
    try {
      return new URL(API_BASE_URL).origin;
    } catch {
      return API_BASE_URL;
    }
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return '';
}

function isPreviewOrLocalUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes('ais-dev-') ||
    lower.includes('localhost') ||
    lower.includes('127.0.0.1') ||
    lower.includes('0.0.0.0') ||
    lower.includes('[::1]')
  );
}

export function buildManualWebhookCallbackUrl(serverCallbackUrl?: string): string {
  if (WEBHOOK_URL_OVERRIDE) {
    return WEBHOOK_URL_OVERRIDE;
  }
  const trimmedServerUrl = (serverCallbackUrl || '').trim();
  if (
    trimmedServerUrl &&
    /^https?:\/\//i.test(trimmedServerUrl) &&
    !isPreviewOrLocalUrl(trimmedServerUrl)
  ) {
    return trimmedServerUrl;
  }
  if (API_BASE_URL) {
    const origin = getBackendOrigin().replace(/\/+$/, '');
    return origin ? `${origin}/api/webhook/whatsapp` : '/api/webhook/whatsapp';
  }
  if (trimmedServerUrl && /^https?:\/\//i.test(trimmedServerUrl)) {
    return trimmedServerUrl;
  }
  if (trimmedServerUrl.startsWith('/')) {
    return trimmedServerUrl;
  }
  const origin = getBackendOrigin().replace(/\/+$/, '');
  return origin ? `${origin}/api/webhook/whatsapp` : '/api/webhook/whatsapp';
}

export function buildMetaWebhookCallbackUrl(serverCallbackUrl?: string): string {
  const trimmedServerUrl = (serverCallbackUrl || '').trim();
  if (
    trimmedServerUrl &&
    /^https?:\/\//i.test(trimmedServerUrl) &&
    !isPreviewOrLocalUrl(trimmedServerUrl)
  ) {
    return trimmedServerUrl;
  }
  if (API_BASE_URL) {
    const origin = getBackendOrigin().replace(/\/+$/, '');
    return origin ? `${origin}/api/webhooks/meta` : '/api/webhooks/meta';
  }
  if (trimmedServerUrl && /^https?:\/\//i.test(trimmedServerUrl)) {
    return trimmedServerUrl;
  }
  if (trimmedServerUrl.startsWith('/')) {
    return trimmedServerUrl;
  }
  const origin = getBackendOrigin().replace(/\/+$/, '');
  return origin ? `${origin}/api/webhooks/meta` : '/api/webhooks/meta';
}

async function performApiFetch(path: string, init?: RequestInit): Promise<Response> {
  const targetUrl = apiUrl(path);
  try {
    return await fetch(targetUrl, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers || {}),
      },
    });
  } catch (err) {
    const backendLabel = API_BASE_URL || 'this domain (same-origin)';
    const detail = err instanceof Error ? err.message : 'Network error';
    throw new Error(
      `Unable to reach the CRM backend at ${backendLabel} (${detail}). Confirm the Node/Express backend is running, reachable over HTTPS, and allows CORS from this origin.`,
    );
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const targetUrl = apiUrl(path);
  const response = await performApiFetch(path, init);

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const data = isJson ? await response.json().catch(() => ({})) : {};

  if (!response.ok) {
    if (typeof data?.error === 'string' && data.error.trim()) {
      throw new Error(data.error);
    }
    if (!isJson && response.status === 404) {
      const hint = API_BASE_URL
        ? `Check that ${API_BASE_URL} points to the running Express backend (server.ts).`
        : 'Set VITE_API_BASE_URL to your external Node/Express backend URL if /api/* is hosted separately.';
      throw new Error(`CRM backend route not found (HTTP 404 at ${targetUrl}). ${hint}`);
    }
    throw new Error(`Request to ${targetUrl} failed with HTTP status ${response.status}.`);
  }

  if (!isJson) {
    throw new Error(
      `CRM backend route ${targetUrl} returned ${contentType || 'non-JSON'} instead of JSON. Ensure hosting routes /api/* to server.ts (or set VITE_API_BASE_URL).`,
    );
  }

  return data as T;
}

async function postAbsoluteJson<T>(
  url: string,
  body: Record<string, unknown>,
  label: string,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Network error';
    throw new Error(
      `Unable to reach ${label} at ${url} (${detail}). Confirm the Firebase Cloud Function is deployed and allows CORS from this origin.`,
    );
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const data = (isJson ? await response.json().catch(() => ({})) : {}) as Record<string, unknown>;

  if (!response.ok) {
    if (typeof data.error === 'string' && data.error.trim()) {
      throw new Error(data.error);
    }
    if (typeof data.message === 'string' && data.message.trim()) {
      throw new Error(data.message);
    }
    throw new Error(`${label} failed with HTTP status ${response.status} (${url}).`);
  }

  if (!isJson) {
    throw new Error(
      `${label} at ${url} returned ${contentType || 'non-JSON'} instead of JSON. Check the configured Cloud Function URL.`,
    );
  }

  return data as T;
}

async function getAbsoluteJson<T>(url: string, label: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { method: 'GET' });
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Network error';
    throw new Error(
      `Unable to reach ${label} at ${url} (${detail}). Confirm the Firebase Cloud Function is deployed and allows CORS from this origin.`,
    );
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const data = (isJson ? await response.json().catch(() => ({})) : {}) as Record<string, unknown>;

  if (!response.ok) {
    if (typeof data.error === 'string' && data.error.trim()) {
      throw new Error(data.error);
    }
    throw new Error(`${label} failed with HTTP status ${response.status} (${url}).`);
  }

  if (!isJson) {
    throw new Error(
      `${label} at ${url} returned ${contentType || 'non-JSON'} instead of JSON. Check the configured Cloud Function URL.`,
    );
  }

  return data as T;
}

export const api = {
  getHealth: () =>
    requestJson<{ ok: boolean; status: string; service: string; manualWebhookCallbackUrl: string }>(
      '/api/health',
    ),

  getConfigStatus: (): Promise<ConfigStatus> =>
    FN_CONFIG_STATUS
      ? getAbsoluteJson<ConfigStatus>(FN_CONFIG_STATUS, 'configStatus function')
      : requestJson<ConfigStatus>('/api/config/status'),

  updatePublicMetaConfig: (payload: {
    metaAppId: string;
    metaConfigId: string;
    graphApiVersion: string;
  }) =>
    requestJson<ConfigStatus>('/api/config/meta', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  resetPublicMetaConfig: () =>
    requestJson<ConfigStatus>('/api/config/meta', {
      method: 'DELETE',
    }),

  getDashboardSummary: async (): Promise<DashboardSummary> => {
    const data = FN_DASHBOARD_SUMMARY
      ? await getAbsoluteJson<DashboardSummary>(FN_DASHBOARD_SUMMARY, 'dashboardSummary function')
      : await requestJson<DashboardSummary>('/api/dashboard/summary');
    return {
      connectedAccounts: Number(data?.connectedAccounts || 0),
      totalAccounts: Number(data?.totalAccounts || 0),
      totalContacts: Number(data?.totalContacts || 0),
      messagesSent: Number(data?.messagesSent || 0),
      messagesReceived: Number(data?.messagesReceived || 0),
      connectionStatus: normalizeAccountStatus(data?.connectionStatus),
      recentConversations: Array.isArray(data?.recentConversations) ? data.recentConversations : [],
    };
  },

  getAccounts: async (): Promise<{ accounts: WhatsAppAccount[] }> => {
    const data = FN_ACCOUNTS
      ? await getAbsoluteJson<{ accounts: WhatsAppAccount[] }>(FN_ACCOUNTS, 'listAccounts function')
      : await requestJson<{ accounts: WhatsAppAccount[] }>('/api/accounts');
    const rawAccounts = Array.isArray(data?.accounts) ? data.accounts : [];
    return {
      accounts: rawAccounts.map((acc) => ({
        ...acc,
        status: normalizeAccountStatus(acc.status),
      })),
    };
  },

  startEmbeddedSignup: (onboardingMode: OnboardingMode) =>
    requestJson<EmbeddedSignupStartResponse>('/api/meta/embedded-signup/start', {
      method: 'POST',
      body: JSON.stringify({ onboardingMode }),
    }),

  exchangeEmbeddedSignup: (payload: {
    state: string;
    code: string;
    wabaId?: string;
    phoneNumberId?: string;
    businessPortfolioId?: string;
    onboardingMode: OnboardingMode;
    isOnBizAppEvent?: boolean;
    pin?: string;
  }) =>
    requestJson<{ account: WhatsAppAccount; warning?: string }>(
      '/api/meta/embedded-signup/exchange',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  registerAccount: (accountId: string, pin: string) =>
    requestJson<{ account: WhatsAppAccount; warning?: string }>(
      `/api/accounts/${encodeURIComponent(accountId)}/register`,
      {
        method: 'POST',
        body: JSON.stringify({ pin }),
      },
    ),

  subscribeAccountWebhook: (accountId: string) =>
    requestJson<{ account: WhatsAppAccount; warning?: string }>(
      `/api/accounts/${encodeURIComponent(accountId)}/subscribe-webhook`,
      {
        method: 'POST',
      },
    ),

  verifyAccount: (accountId: string) =>
    requestJson<{ account: WhatsAppAccount; warning?: string }>(
      `/api/accounts/${encodeURIComponent(accountId)}/verify`,
      {
        method: 'POST',
      },
    ),

  disconnectAccount: (accountId: string) =>
    requestJson<{ ok: boolean }>(`/api/accounts/${encodeURIComponent(accountId)}`, {
      method: 'DELETE',
    }),

  connectManualWhatsApp: (payload: ManualConnectPayload): Promise<ManualConnectResponse> => {
    if (FN_MANUAL_CONNECT) {
      return postAbsoluteJson<ManualConnectResponse>(
        FN_MANUAL_CONNECT,
        {
          inbox_name: payload.inboxName,
          phone_number_id: payload.phoneNumberId,
          waba_id: payload.wabaId,
          access_token: payload.accessToken,
          meta_app_id: payload.metaAppId,
          meta_app_secret: payload.metaAppSecret,
        },
        'manualConnect function',
      );
    }
    return requestJson<ManualConnectResponse>('/api/whatsapp/manual/connect', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getManualWebhookSetup: (accountId: string) =>
    requestJson<ManualWebhookSetupResponse>(
      `/api/whatsapp/manual/${encodeURIComponent(accountId)}/webhook-setup`,
    ),

  verifyManualWebhook: async (accountId: string): Promise<ManualVerifyWebhookResponse> => {
    if (FN_VERIFY_WEBHOOK) {
      const fnData = await postAbsoluteJson<{
        ok?: boolean;
        subscribed?: boolean;
        webhookVerified?: boolean;
        challengeVerified?: boolean;
        status?: string;
        message?: string;
        error?: string;
      }>(FN_VERIFY_WEBHOOK, { accountId }, 'verifyWebhook function');
      const webhookVerified = Boolean(fnData.webhookVerified ?? fnData.challengeVerified);
      const subscribed = Boolean(fnData.subscribed);
      return {
        ok: Boolean(fnData.ok ?? (subscribed && webhookVerified)),
        subscribed,
        webhookVerified,
        challengeVerified: webhookVerified,
        status: fnData.status,
        message: fnData.message,
        error: fnData.error,
      };
    }

    const path = '/api/whatsapp/manual/verify-webhook';
    const targetUrl = apiUrl(path);
    const response = await performApiFetch(path, {
      method: 'POST',
      body: JSON.stringify({ accountId }),
    });
    const contentType = response.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    const data = isJson
      ? ((await response.json().catch(() => ({}))) as ManualVerifyWebhookResponse)
      : ({} as ManualVerifyWebhookResponse);

    if (!response.ok && !data.error) {
      if (!isJson && response.status === 404) {
        throw new Error(
          `Webhook verification route not found (HTTP 404 at ${targetUrl}). Set VITE_FN_VERIFY_WEBHOOK or VITE_API_BASE_URL to your deployed backend.`,
        );
      }
      throw new Error(`Webhook verification at ${targetUrl} failed with status ${response.status}.`);
    }
    if (!isJson) {
      throw new Error(
        `Webhook verification route ${targetUrl} returned ${contentType || 'non-JSON'} instead of JSON. Ensure hosting routes /api/* to server.ts or configure VITE_FN_VERIFY_WEBHOOK.`,
      );
    }
    return data;
  },

  getTemplates: (accountId: string) =>
    requestJson<{
      templates: MetaTemplate[];
      isTestNumber?: boolean;
      wabaId?: string;
      error?: string;
    }>(`/api/templates?accountId=${encodeURIComponent(accountId)}`),

  createTemplate: (payload: CreateTemplatePayload) =>
    requestJson<{ template: MetaTemplate }>('/api/templates/submit', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  submitTemplate: (payload: CreateTemplatePayload) =>
    requestJson<{ template: MetaTemplate }>('/api/templates/submit', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getTemplateDrafts: (accountId?: string) =>
    requestJson<{ drafts: MetaTemplate[] }>(
      `/api/templates/drafts${accountId ? `?accountId=${encodeURIComponent(accountId)}` : ''}`,
    ),

  saveTemplateDraft: (payload: SaveTemplateDraftPayload) =>
    requestJson<{ draft: MetaTemplate }>('/api/templates/drafts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteTemplateDraft: (id: string) =>
    requestJson<{ ok: boolean; id: string }>(
      `/api/templates/drafts/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),

  deleteTemplate: (name: string, accountId: string) =>
    requestJson<{ ok: boolean; name: string }>(
      `/api/templates/${encodeURIComponent(name)}?accountId=${encodeURIComponent(accountId)}`,
      { method: 'DELETE' },
    ),

  getApprovedTemplates: (accountId: string) =>
    requestJson<{ templates: ApprovedTemplate[]; isTestNumber?: boolean; error?: string }>(
      `/api/meta/templates?accountId=${encodeURIComponent(accountId)}`,
    ),

  getConversations: (search?: string) => {
    const qs = search ? `?search=${encodeURIComponent(search)}` : '';
    return FN_CONVERSATIONS
      ? getAbsoluteJson<{ conversations: Conversation[] }>(
          `${FN_CONVERSATIONS}${qs}`,
          'listConversations function',
        )
      : requestJson<{ conversations: Conversation[] }>(`/api/conversations${qs}`);
  },

  getConversationMessages: (conversationId: string) =>
    requestJson<{ conversation: Conversation; messages: Message[] }>(
      `/api/conversations/${encodeURIComponent(conversationId)}/messages`,
    ),

  markConversationRead: (conversationId: string) =>
    requestJson<{ conversation: Conversation }>(
      `/api/conversations/${encodeURIComponent(conversationId)}/read`,
      { method: 'POST' },
    ),

  sendMessages: async (payload: {
    accountId: string;
    recipients: string[];
    recipientPayloads?: Array<{
      phone: string;
      name?: string;
      templateParams?: string[];
    }>;
    mode: 'text' | 'template';
    text?: string;
    templateName?: string;
    templateLanguage?: string;
    templateParams?: string[];
  }): Promise<{ results: SendResultItem[] }> => {
    if (FN_SEND_MESSAGE && payload.mode === 'text') {
      const results: SendResultItem[] = [];
      const text = (payload.text || '').trim();
      for (const recipient of payload.recipients) {
        try {
          const fnRes = await postAbsoluteJson<{ ok: boolean; messageId?: string; error?: string }>(
            FN_SEND_MESSAGE,
            {
              accountId: payload.accountId,
              to: recipient,
              text,
            },
            'sendMessage function',
          );
          if (fnRes.ok) {
            results.push({
              recipientPhone: recipient,
              status: 'accepted',
              metaMessageId: fnRes.messageId,
            });
          } else {
            results.push({
              recipientPhone: recipient,
              status: 'failed',
              errorMessage: fnRes.error || 'Meta Cloud API rejected message.',
            });
          }
        } catch (err) {
          results.push({
            recipientPhone: recipient,
            status: 'failed',
            errorMessage: err instanceof Error ? err.message : 'Failed to send message.',
          });
        }
      }
      return { results };
    }

    if (FN_SEND_MESSAGE && payload.mode === 'template' && !API_BASE_URL) {
      throw new Error(
        'Template sending is not yet configured on the sendMessage Cloud Function. Switch to Free-form text mode or set VITE_API_BASE_URL for template sends.',
      );
    }

    return requestJson<{ results: SendResultItem[] }>('/api/messages/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getSendHistory: () =>
    FN_MESSAGE_HISTORY
      ? getAbsoluteJson<{ history: SendHistoryItem[] }>(
          FN_MESSAGE_HISTORY,
          'messageHistory function',
        )
      : requestJson<{ history: SendHistoryItem[] }>('/api/messages/history'),

  getContacts: (search?: string) => {
    const qs = search ? `?search=${encodeURIComponent(search)}` : '';
    return FN_CONTACTS
      ? getAbsoluteJson<{ contacts: Contact[] }>(`${FN_CONTACTS}${qs}`, 'listContacts function')
      : requestJson<{ contacts: Contact[] }>(`/api/contacts${qs}`);
  },

  createContact: (payload: { name: string; phone: string; notes?: string }) =>
    requestJson<{ contact: Contact }>('/api/contacts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateContact: (id: string, payload: { name: string; phone: string; notes?: string }) =>
    requestJson<{ contact: Contact }>(`/api/contacts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteContact: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/contacts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  importContacts: (contacts: Array<{ name: string; phone: string; notes?: string }>) =>
    requestJson<{ imported: number; skippedDuplicates: number; invalidRows: number }>(
      '/api/contacts/import',
      {
        method: 'POST',
        body: JSON.stringify({ contacts }),
      },
    ),

  exportContactsUrl: apiUrl('/api/contacts/export'),
};
