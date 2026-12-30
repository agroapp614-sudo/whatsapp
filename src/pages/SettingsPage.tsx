import React, { useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, RotateCcw, Save } from 'lucide-react';
import type { ConfigStatus, WhatsAppAccount } from '../types';
import { api, buildMetaWebhookCallbackUrl } from '../lib/api';
import { formatDateTime, statusLabel } from '../lib/format';

interface SettingsPageProps {
  config: ConfigStatus | null;
  accounts: WhatsAppAccount[];
  loading: boolean;
  onRefresh: () => void;
}

export function SettingsPage({ config, accounts, loading, onRefresh }: SettingsPageProps) {
  const [copied, setCopied] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState(false);

  const [metaAppId, setMetaAppId] = useState('');
  const [metaConfigId, setMetaConfigId] = useState('');
  const [graphApiVersion, setGraphApiVersion] = useState('v27.0');
  const [savingMeta, setSavingMeta] = useState(false);
  const [resettingMeta, setResettingMeta] = useState(false);
  const [metaSaveMessage, setMetaSaveMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!config) return;
    setMetaAppId(config.metaAppId || '');
    setMetaConfigId(config.metaConfigId || '');
    setGraphApiVersion(config.graphApiVersion || 'v27.0');
  }, [config?.metaAppId, config?.metaConfigId, config?.graphApiVersion]);

  const hasSettingsOverride =
    config?.publicMetaConfigSource?.appId === 'settings' ||
    config?.publicMetaConfigSource?.configId === 'settings' ||
    config?.publicMetaConfigSource?.graphApiVersion === 'settings';

  const envTemplate = [
    `META_APP_ID=${config?.metaAppId || '2413889632479067'}`,
    'META_APP_SECRET=',
    `META_CONFIG_ID=${config?.metaConfigId || '1531881220006353'}`,
    'META_WEBHOOK_VERIFY=',
    `META_GRAPH_API_VERSION=${config?.graphApiVersion || 'v27.0'}`,
    'META_ACCESS_TOKEN=',
  ].join('\n');

  const handleSavePublicMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    setMetaSaveMessage(null);
    setSavingMeta(true);
    try {
      await api.updatePublicMetaConfig({
        metaAppId: metaAppId.trim(),
        metaConfigId: metaConfigId.trim(),
        graphApiVersion: graphApiVersion.trim() || 'v27.0',
      });
      setMetaSaveMessage({
        type: 'success',
        text: 'Saved to backend and active immediately (no server restart required).',
      });
      onRefresh();
    } catch (err) {
      setMetaSaveMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save Meta settings.',
      });
    } finally {
      setSavingMeta(false);
    }
  };

  const handleResetPublicMeta = async () => {
    setMetaSaveMessage(null);
    setResettingMeta(true);
    try {
      await api.resetPublicMetaConfig();
      setMetaSaveMessage({
        type: 'success',
        text: 'Reverted to server environment / default public Meta IDs.',
      });
      onRefresh();
    } catch (err) {
      setMetaSaveMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to reset Meta settings.',
      });
    } finally {
      setResettingMeta(false);
    }
  };

  const displayedWebhookUrl = config?.webhookCallbackUrl
    ? buildMetaWebhookCallbackUrl(config.webhookCallbackUrl)
    : '';

  const handleCopyWebhook = async () => {
    if (!displayedWebhookUrl) return;
    try {
      await navigator.clipboard.writeText(displayedWebhookUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const handleCopyEnv = async () => {
    try {
      await navigator.clipboard.writeText(envTemplate);
      setCopiedEnv(true);
      setTimeout(() => setCopiedEnv(false), 2000);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111816]">Settings</h1>
          <p className="text-sm text-[#4e5d56] mt-1">
            Review integration readiness, webhook endpoints, and connected account details. No
            access tokens or secrets are exposed here.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0 min-h-[40px]"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh status
        </button>
      </div>

      {/* Public Meta App Settings (Editable, persisted on backend) */}
      <section className="bg-white border border-[#e2e8e4] rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#111816]">Public Meta App Settings</h2>
            <p className="text-sm text-[#4e5d56] mt-1">
              Update non-secret Meta identifiers here and save directly to the backend. Private
              secrets are never entered or stored through the frontend.
            </p>
          </div>
          {config?.publicMetaConfigUpdatedAt && (
            <span className="text-xs text-[#607068] whitespace-nowrap font-mono tabular-nums">
              Saved {formatDateTime(config.publicMetaConfigUpdatedAt)}
            </span>
          )}
        </div>

        <form onSubmit={handleSavePublicMeta} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="meta-app-id"
                className="block text-xs font-medium text-[#111816] mb-1.5"
              >
                Meta App ID <span className="font-mono text-[#607068]">(META_APP_ID)</span>
              </label>
              <input
                id="meta-app-id"
                type="text"
                inputMode="numeric"
                value={metaAppId}
                onChange={(e) => setMetaAppId(e.target.value)}
                placeholder="2413889632479067"
                required
                className="w-full px-3 py-2 text-sm font-mono text-[#111816] bg-white border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
              />
            </div>

            <div>
              <label
                htmlFor="meta-config-id"
                className="block text-xs font-medium text-[#111816] mb-1.5"
              >
                Configuration ID <span className="font-mono text-[#607068]">(META_CONFIG_ID)</span>
              </label>
              <input
                id="meta-config-id"
                type="text"
                inputMode="numeric"
                value={metaConfigId}
                onChange={(e) => setMetaConfigId(e.target.value)}
                placeholder="1531881220006353"
                required
                className="w-full px-3 py-2 text-sm font-mono text-[#111816] bg-white border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
              />
            </div>

            <div>
              <label
                htmlFor="meta-graph-version"
                className="block text-xs font-medium text-[#111816] mb-1.5"
              >
                Graph API Version
              </label>
              <input
                id="meta-graph-version"
                type="text"
                value={graphApiVersion}
                onChange={(e) => setGraphApiVersion(e.target.value)}
                placeholder="v27.0"
                required
                className="w-full px-3 py-2 text-sm font-mono text-[#111816] bg-white border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="submit"
              disabled={savingMeta || resettingMeta || !config}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap min-h-[38px]"
            >
              <Save className="w-4 h-4" />
              {savingMeta ? 'Saving…' : 'Save to backend'}
            </button>
            {hasSettingsOverride && (
              <button
                type="button"
                onClick={handleResetPublicMeta}
                disabled={savingMeta || resettingMeta}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap min-h-[38px]"
              >
                <RotateCcw className="w-4 h-4" />
                {resettingMeta ? 'Resetting…' : 'Reset to defaults'}
              </button>
            )}
            {metaSaveMessage && (
              <span
                className={`text-xs font-medium ${
                  metaSaveMessage.type === 'success' ? 'text-[#16a34a]' : 'text-red-600'
                }`}
              >
                {metaSaveMessage.text}
              </span>
            )}
          </div>
        </form>
      </section>

      {/* Meta Integration Status */}
      <section className="bg-white border border-[#e2e8e4] rounded-xl p-6">
        <h2 className="text-base font-semibold text-[#111816]">
          Meta Integration Configuration Status
        </h2>
        <p className="text-sm text-[#4e5d56] mt-1">
          Private secrets (<span className="font-mono text-xs">META_APP_SECRET</span>,{' '}
          <span className="font-mono text-xs">META_WEBHOOK_VERIFY</span>, and{' '}
          <span className="font-mono text-xs">META_ACCESS_TOKEN</span>) are kept strictly
          server-side in your Secrets manager or <span className="font-mono text-xs">.env</span>{' '}
          file.
        </p>

        <div className="mt-5 divide-y divide-[#e2e8e4] border-t border-b border-[#e2e8e4] text-sm">
          {[
            {
              name: 'META_APP_ID',
              desc: config?.metaAppId
                ? `Public Meta App ID used for Embedded Signup SDK initialization (${config.metaAppId})`
                : 'Public Meta App ID used for Embedded Signup SDK initialization',
              set: config?.configured.appId ?? false,
            },
            {
              name: 'META_APP_SECRET',
              desc: 'Private secret for code exchange and webhook HMAC-SHA256 verification',
              set: config?.configured.appSecret ?? false,
            },
            {
              name: 'META_CONFIG_ID',
              desc: config?.metaConfigId
                ? `Embedded Signup configuration ID from Meta App Dashboard (${config.metaConfigId})`
                : 'Embedded Signup configuration ID from Meta App Dashboard',
              set: config?.configured.configId ?? false,
            },
            {
              name: 'META_WEBHOOK_VERIFY',
              desc: 'Secret verification string checked during Meta webhook subscription challenge (legacy fallback: META_WEBHOOK_VERIFY_TOKEN)',
              set: config?.configured.webhookVerify ?? false,
            },
            {
              name: 'META_ACCESS_TOKEN',
              desc: 'Optional System User token kept server-side for persistent API calls across restarts',
              set: config?.configured.systemAccessToken ?? false,
            },
          ].map((row) => (
            <div key={row.name} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="font-mono text-xs font-medium text-[#111816]">{row.name}</div>
                <div className="text-xs text-[#607068] mt-0.5">{row.desc}</div>
              </div>
              <span
                className={`text-xs font-medium whitespace-nowrap ${
                  !config ? 'text-[#6c7c74]' : row.set ? 'text-[#16a34a]' : 'text-[#6c7c74]'
                }`}
              >
                {!config ? 'Checking…' : row.set ? 'Configured' : 'Not configured'}
              </span>
            </div>
          ))}
        </div>

        <div className="mt-5 pt-4 border-t border-[#e2e8e4]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
            <div>
              <h3 className="text-sm font-medium text-[#111816]">
                Local / Self-Hosted <span className="font-mono text-xs">.env</span> Template
              </h3>
              <p className="text-xs text-[#607068] mt-0.5">
                Copy into your local <span className="font-mono">.env</span> file (or server environment
                variables) and fill in the secret values directly on the server.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyEnv}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {copiedEnv ? (
                <Check className="w-3.5 h-3.5 text-[#16a34a]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedEnv ? 'Copied template' : 'Copy .env'}
            </button>
          </div>
          <pre className="p-3.5 bg-[#f8faf9] border border-[#e2e8e4] rounded-lg font-mono text-xs text-[#111816] overflow-x-auto leading-relaxed">
            {envTemplate}
          </pre>
        </div>

        {config?.storageNotice && (
          <p className="text-xs text-[#607068] mt-4 leading-relaxed">{config.storageNotice}</p>
        )}
      </section>

      {/* Webhook Configuration */}
      <section className="bg-white border border-[#e2e8e4] rounded-xl p-6">
        <h2 className="text-base font-semibold text-[#111816]">Webhook Configuration Status</h2>
        <p className="text-sm text-[#4e5d56] mt-1">
          Register this callback URL under WhatsApp → Configuration in your Meta App Dashboard and
          subscribe to{' '}
          <span className="font-mono text-xs text-[#111816]">
            {(config?.webhookFields || ['messages', 'smb_message_echoes', 'smb_app_state_sync']).join(', ')}
          </span>
          .
        </p>

        <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="flex-1 px-3.5 py-2.5 bg-[#f8faf9] border border-[#e2e8e4] rounded-lg font-mono text-xs text-[#111816] break-all">
            {displayedWebhookUrl || 'Loading callback URL…'}
          </div>
          <button
            type="button"
            onClick={handleCopyWebhook}
            disabled={!displayedWebhookUrl}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="w-4 h-4 text-[#16a34a]" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Copied' : 'Copy URL'}
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#e2e8e4] text-sm">
          <div>
            <div className="text-xs text-[#607068]">Signature check</div>
            <div className="font-medium text-[#111816] mt-1">
              {config?.webhooksReady ? 'HMAC-SHA256 active' : 'Awaiting META_APP_SECRET'}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#607068]">Last verified by Meta</div>
            <div className="font-mono text-xs text-[#111816] mt-1 tabular-nums">
              {formatDateTime(config?.webhookLastVerifiedAt)}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#607068]">Last webhook event</div>
            <div className="font-mono text-xs text-[#111816] mt-1 tabular-nums">
              {formatDateTime(config?.webhookLastEventAt)}
            </div>
          </div>
        </div>
      </section>

      {/* Connected Accounts Summary */}
      <section className="bg-white border border-[#e2e8e4] rounded-xl p-6">
        <h2 className="text-base font-semibold text-[#111816]">
          Connected WhatsApp Account Details
        </h2>
        {accounts.length === 0 ? (
          <p className="text-sm text-[#4e5d56] mt-2">
            No WhatsApp Business numbers are currently connected.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-[#e2e8e4] border-t border-b border-[#e2e8e4] text-sm">
            {accounts.map((acc) => (
              <div key={acc.id} className="py-3.5 grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <div className="font-mono font-medium text-[#111816] tabular-nums">
                    {acc.displayPhoneNumber}
                  </div>
                  <div className="text-xs text-[#607068] mt-0.5">{acc.wabaName}</div>
                </div>
                <div className="font-mono text-xs text-[#4e5d56] tabular-nums">
                  <div>WABA: {acc.wabaId}</div>
                  <div>Phone ID: {acc.phoneNumberId}</div>
                </div>
                <div className="text-xs text-[#4e5d56]">
                  <div>
                    Mode:{' '}
                    {acc.connectionType === 'manual'
                      ? 'Manual Cloud API'
                      : acc.onboardingMode === 'coexistence'
                        ? 'Coexistence'
                        : 'Cloud API'}
                  </div>
                  <div>
                    Webhook:{' '}
                    {acc.connectionType === 'manual'
                      ? acc.webhookStatus === 'verified'
                        ? 'Verified'
                        : 'Pending'
                      : acc.webhookSubscribed
                        ? 'Subscribed'
                        : 'Pending'}
                  </div>
                </div>
                <div className="text-xs md:text-right">
                  <div
                    className={`font-medium ${
                      acc.status === 'connected' ? 'text-[#16a34a]' : 'text-amber-700'
                    }`}
                  >
                    {statusLabel(acc.status)}
                  </div>
                  <div className="text-[#607068] mt-0.5">
                    Token source:{' '}
                    {acc.tokenSource === 'manual_credentials'
                      ? 'Manual API credentials (memory)'
                      : acc.tokenSource === 'embedded_signup'
                        ? 'Embedded Signup (memory)'
                        : acc.tokenSource === 'env_system_token'
                          ? 'Server env secret'
                          : 'Missing'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Basic Application Info */}
      <section className="bg-white border border-[#e2e8e4] rounded-xl p-6">
        <h2 className="text-base font-semibold text-[#111816]">Application Information</h2>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
          <div>
            <div className="text-xs text-[#607068]">Application</div>
            <div className="font-medium text-[#111816] mt-1">WhatsApp CRM</div>
          </div>
          <div>
            <div className="text-xs text-[#607068]">Graph API Version</div>
            <div className="font-mono text-xs text-[#111816] mt-1">
              {config?.graphApiVersion || 'v27.0'}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#607068]">Firebase Project ID</div>
            <div className="font-mono text-xs text-[#111816] mt-1 break-all">
              {config?.firebase.projectId || 'Not detected'}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#607068]">Firestore Database ID</div>
            <div className="font-mono text-xs text-[#111816] mt-1 break-all">
              {config?.firebase.firestoreDatabaseId || 'Not detected'}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
