/**
 * Centralized Meta WhatsApp Cloud API configuration loader.
 *
 * Set your 4 Meta values in ONE place:
 *   - On AI Studio: AI Studio Secrets panel
 *   - Locally / on your server: a `.env` (or `.env.local`) file next to this file
 *
 * Required keys:
 *   META_APP_ID=2413889632479067
 *   META_APP_SECRET=<your_secret_from_meta_dashboard>
 *   META_CONFIG_ID=1531881220006353
 *   META_WEBHOOK_VERIFY=<your_webhook_verify_token>
 *
 * Never hardcode META_APP_SECRET or META_WEBHOOK_VERIFY in source files.
 */
import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load local env files reliably whether started from project root or another cwd.
// override: false ensures host / AI Studio Secrets always take precedence.
for (const envPath of [
  path.resolve(__dirname, '.env.local'),
  path.resolve(__dirname, '.env'),
  path.resolve(process.cwd(), '.env.local'),
  path.resolve(process.cwd(), '.env'),
]) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
}

export const DEFAULT_META_APP_ID = '2413889632479067';
export const DEFAULT_META_CONFIG_ID = '1531881220006353';
export const EMBEDDED_SIGNUP_VERSION = 'v4';
export const REQUIRED_WEBHOOK_FIELDS = ['messages', 'smb_message_echoes', 'smb_app_state_sync'];

export const NUMERIC_META_ID_REGEX = /^\d{5,32}$/;
export const GRAPH_API_VERSION_REGEX = /^v\d{1,2}\.\d{1,2}$/;

export const DEFAULT_GRAPH_API_VERSION = GRAPH_API_VERSION_REGEX.test(
  process.env.META_GRAPH_API_VERSION || '',
)
  ? (process.env.META_GRAPH_API_VERSION as string)
  : 'v27.0';

export interface PublicMetaConfigOverride {
  appId?: string;
  configId?: string;
  graphApiVersion?: string;
  updatedAt?: string;
}

export function resolveGraphApiVersion(override?: PublicMetaConfigOverride): string {
  const saved = override?.graphApiVersion;
  if (saved && GRAPH_API_VERSION_REGEX.test(saved)) return saved;
  return DEFAULT_GRAPH_API_VERSION;
}

export function resolveMetaGraphBase(override?: PublicMetaConfigOverride): string {
  return `https://graph.facebook.com/${resolveGraphApiVersion(override)}`;
}

export function readMetaEnvConfig(override?: PublicMetaConfigOverride) {
  const savedAppId = override?.appId;
  const envAppId = process.env.META_APP_ID?.trim() || '';
  const appId = savedAppId || envAppId || DEFAULT_META_APP_ID;

  const savedConfigId = override?.configId;
  const envConfigId = process.env.META_CONFIG_ID?.trim() || '';
  const configId = savedConfigId || envConfigId || DEFAULT_META_CONFIG_ID;

  const graphApiVersion = resolveGraphApiVersion(override);

  // Private secrets are read strictly from server environment variables.
  const appSecret = process.env.META_APP_SECRET?.trim() || '';
  const primaryVerify = process.env.META_WEBHOOK_VERIFY?.trim() || '';
  const legacyVerify = process.env.META_WEBHOOK_VERIFY_TOKEN?.trim() || '';
  const webhookVerify = primaryVerify || legacyVerify;
  const webhookVerifyEnvSource: 'META_WEBHOOK_VERIFY' | 'META_WEBHOOK_VERIFY_TOKEN' | 'missing' =
    primaryVerify
      ? 'META_WEBHOOK_VERIFY'
      : legacyVerify
        ? 'META_WEBHOOK_VERIFY_TOKEN'
        : 'missing';
  const systemAccessToken = process.env.META_ACCESS_TOKEN?.trim() || '';

  const missingEnvVars: string[] = [];
  if (!appId) missingEnvVars.push('META_APP_ID');
  if (!appSecret) missingEnvVars.push('META_APP_SECRET');
  if (!configId) missingEnvVars.push('META_CONFIG_ID');
  if (!webhookVerify) missingEnvVars.push('META_WEBHOOK_VERIFY');

  return {
    appId,
    appSecret,
    configId,
    graphApiVersion,
    webhookVerify,
    webhookVerifyEnvSource,
    systemAccessToken,
    missingEnvVars,
    embeddedSignupReady: Boolean(appId && appSecret && configId),
    webhooksReady: Boolean(appSecret && webhookVerify),
    publicSources: {
      appId: savedAppId ? 'settings' : envAppId ? 'env' : 'default',
      configId: savedConfigId ? 'settings' : envConfigId ? 'env' : 'default',
      graphApiVersion: override?.graphApiVersion
        ? 'settings'
        : process.env.META_GRAPH_API_VERSION?.trim()
          ? 'env'
          : 'default',
    } as const,
    publicUpdatedAt: override?.updatedAt || null,
  };
}
