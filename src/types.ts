export type NavSection =
  | 'dashboard'
  | 'accounts'
  | 'inbox'
  | 'sender'
  | 'templates'
  | 'contacts'
  | 'settings';

export type OnboardingMode = 'new_number' | 'coexistence';

export type AccountStatus =
  | 'not_connected'
  | 'configuration_required'
  | 'authorizing'
  | 'waiting_verification'
  | 'registration_pending'
  | 'webhook_pending'
  | 'connected'
  | 'failed'
  | 'disconnected';

export type MessageDirection = 'inbound' | 'outbound';

export type MessageType =
  | 'text'
  | 'template'
  | 'image'
  | 'document'
  | 'audio'
  | 'video'
  | 'unknown';

export type MessageStatus =
  | 'received'
  | 'accepted'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed';

export interface WhatsAppAccount {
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
  onboardingMode: OnboardingMode;
  status: AccountStatus;
  webhookSubscribed: boolean;
  webhookStatus?: 'pending' | 'verified';
  webhookVerifiedAt?: string;
  codeVerificationStatus?: string;
  isOnBizApp?: boolean;
  platformType?: string;
  qualityRating?: string;
  tokenRef: string;
  hasServerToken: boolean;
  hasAppSecret?: boolean;
  tokenSource: 'embedded_signup' | 'manual_credentials' | 'env_system_token' | 'missing';
  lastError?: string;
  lastVerifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ManualConnectPayload {
  inboxName?: string;
  phoneNumberId: string;
  wabaId: string;
  accessToken: string;
  metaAppId?: string;
  metaAppSecret: string;
}

export interface ManualConnectResponse {
  accountId: string;
  callbackUrl: string;
  callbackUrlWarning?: string;
  verifyToken: string;
  displayPhoneNumber?: string;
  verifiedName?: string;
  inboxName?: string;
  status?: string;
  account?: WhatsAppAccount;
}

export interface ManualWebhookSetupResponse {
  accountId: string;
  callbackUrl: string;
  callbackUrlWarning?: string;
  verifyToken: string;
  rotated: boolean;
  displayPhoneNumber: string;
  inboxName: string;
  status: AccountStatus;
  webhookStatus: 'pending' | 'verified';
}

export interface ManualVerifyWebhookResponse {
  ok: boolean;
  subscribed?: boolean;
  webhookVerified?: boolean;
  challengeVerified?: boolean;
  status?: string;
  message?: string;
  error?: string;
  account?: WhatsAppAccount;
}

export interface Contact {
  id: string;
  name: string;
  phone: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Conversation {
  id: string;
  accountId: string;
  accountPhone?: string;
  contactPhone: string;
  contactName: string;
  lastMessageText?: string;
  lastMessageDirection?: MessageDirection;
  lastMessageAt?: string;
  lastInboundAt?: string;
  unreadCount: number;
  windowOpen: boolean;
  windowExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: string;
  conversationId: string;
  accountId: string;
  metaMessageId?: string;
  direction: MessageDirection;
  type: MessageType;
  body: string;
  templateName?: string;
  status: MessageStatus;
  errorMessage?: string;
  timestamp: string;
  createdAt: string;
  updatedAt: string;
}

export interface SendHistoryItem {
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

export interface ConfigStatus {
  metaAppId: string | null;
  metaConfigId: string | null;
  graphApiVersion: string;
  embeddedSignupVersion: string;
  webhookCallbackUrl: string;
  webhookFields: string[];
  configured: {
    appId: boolean;
    appSecret: boolean;
    configId: boolean;
    webhookVerify: boolean;
    systemAccessToken: boolean;
  };
  webhookVerifyEnvSource: 'META_WEBHOOK_VERIFY' | 'META_WEBHOOK_VERIFY_TOKEN' | 'missing';
  publicMetaConfigSource?: {
    appId: 'settings' | 'env' | 'default';
    configId: 'settings' | 'env' | 'default';
    graphApiVersion: 'settings' | 'env' | 'default';
  };
  publicMetaConfigUpdatedAt?: string | null;
  missingEnvVars: string[];
  embeddedSignupReady: boolean;
  webhooksReady: boolean;
  webhookLastVerifiedAt: string | null;
  webhookLastEventAt: string | null;
  firebase: {
    projectId: string;
    firestoreDatabaseId: string;
    configured: boolean;
  };
  storageNotice: string;
}

export interface EmbeddedSignupStartResponse {
  state: string;
  appId: string;
  configId: string;
  graphApiVersion: string;
  embeddedSignupVersion: string;
  onboardingMode: OnboardingMode;
  extras: {
    setup: Record<string, unknown>;
    version?: string;
    sessionInfoVersion: string;
    featureType?: string;
  };
}

export interface DashboardSummary {
  connectedAccounts: number;
  totalAccounts: number;
  totalContacts: number;
  messagesSent: number;
  messagesReceived: number;
  connectionStatus: AccountStatus;
  recentConversations: Conversation[];
}

export interface ApprovedTemplate {
  id?: string;
  name: string;
  language: string;
  category: string;
  status: string;
  headerText?: string;
  bodyText: string;
  footerText?: string;
  variableCount: number;
  isTestOnly?: boolean;
}

export type MetaTemplateStatus =
  | 'APPROVED'
  | 'PENDING'
  | 'REJECTED'
  | 'DRAFT'
  | 'PAUSED'
  | 'DISABLED'
  | 'IN_APPEAL'
  | 'LIMIT_EXCEEDED'
  | string;

export interface MetaTemplateComponent {
  type: 'HEADER' | 'BODY' | 'FOOTER' | 'BUTTONS' | string;
  format?: string;
  text?: string;
  example?: Record<string, unknown>;
  buttons?: Array<Record<string, unknown>>;
}

export interface MetaTemplate {
  id?: string;
  draftId?: string;
  name: string;
  status: MetaTemplateStatus;
  category: 'UTILITY' | 'MARKETING' | 'AUTHENTICATION' | string;
  language: string;
  components: MetaTemplateComponent[];
  headerText?: string;
  bodyText: string;
  footerText?: string;
  sampleVars?: string[];
  variableCount: number;
  rejectedReason?: string;
  isTestOnly?: boolean;
  isLocalDraft?: boolean;
  hasLocalDraft?: boolean;
  submittedAt?: string;
  updatedAt?: string;
}

export interface CreateTemplatePayload {
  accountId: string;
  name: string;
  category: 'UTILITY' | 'MARKETING' | 'AUTHENTICATION';
  language: string;
  headerText?: string;
  bodyText: string;
  bodyExamples?: string[];
  sampleVars?: string[];
  footerText?: string;
  draftId?: string;
}

export interface SaveTemplateDraftPayload {
  id?: string;
  accountId?: string;
  name: string;
  category: 'UTILITY' | 'MARKETING' | 'AUTHENTICATION';
  language: string;
  headerText?: string;
  bodyText: string;
  footerText?: string;
  sampleVars?: string[];
}

export interface ImportedRecipient {
  phone: string;
  name?: string;
  vars?: Record<string, string>;
}

export interface SendResultItem {
  recipientPhone: string;
  recipientName?: string;
  status: 'accepted' | 'failed';
  metaMessageId?: string;
  errorMessage?: string;
  errorCode?: number;
}
