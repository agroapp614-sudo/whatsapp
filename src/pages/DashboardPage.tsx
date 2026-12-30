import React from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  MessageSquare,
  RefreshCw,
  Send,
  Smartphone,
} from 'lucide-react';
import type { ConfigStatus, Conversation, DashboardSummary, NavSection } from '../types';
import { formatShortTime, getInitials, statusLabel } from '../lib/format';

interface DashboardPageProps {
  summary: DashboardSummary | null;
  config: ConfigStatus | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onNavigate: (section: NavSection) => void;
  onOpenConversation: (conversation: Conversation) => void;
}

export function DashboardPage({
  summary,
  config,
  loading,
  error,
  onRefresh,
  onNavigate,
  onOpenConversation,
}: DashboardPageProps) {
  const connectionStatus = summary?.connectionStatus || 'configuration_required';

  const statusMeta = (() => {
    switch (connectionStatus) {
      case 'connected':
        return {
          title: statusLabel('connected'),
          detail: `${summary?.connectedAccounts ?? 0} verified WhatsApp Business number${
            summary?.connectedAccounts === 1 ? '' : 's'
          } linked via Meta Cloud API.`,
          icon: CheckCircle2,
          tone: 'text-[#16a34a]',
        };
      case 'waiting_verification':
        return {
          title: statusLabel('waiting_verification'),
          detail:
            'Complete SMS, voice, or WhatsApp Business App verification in Meta before connecting.',
          icon: AlertCircle,
          tone: 'text-amber-600',
        };
      case 'registration_pending':
        return {
          title: statusLabel('registration_pending'),
          detail:
            'A WhatsApp Business number is verified and needs 2FA PIN registration in WhatsApp Accounts.',
          icon: AlertCircle,
          tone: 'text-amber-600',
        };
      case 'webhook_pending':
        return {
          title: statusLabel('webhook_pending'),
          detail:
            'Account authorized, but webhook subscription verification has not succeeded yet.',
          icon: AlertCircle,
          tone: 'text-amber-600',
        };
      case 'failed':
        return {
          title: statusLabel('failed'),
          detail:
            'The latest Meta connection check reported an error. Open WhatsApp Accounts to inspect and retry.',
          icon: AlertCircle,
          tone: 'text-red-600',
        };
      case 'not_connected':
      case 'disconnected':
        return {
          title: statusLabel('not_connected'),
          detail:
            'Meta credentials are configured. Click Connect WhatsApp to authorize via Facebook Login for Business.',
          icon: Smartphone,
          tone: 'text-[#4e5d56]',
        };
      default:
        if (!config) {
          if (loading) {
            return {
              title: 'Checking status…',
              detail: 'Reading Meta WhatsApp integration readiness from the backend.',
              icon: Smartphone,
              tone: 'text-[#4e5d56]',
            };
          }
          return {
            title: error ? 'Backend Not Configured' : statusLabel('configuration_required'),
            detail: error
              ? 'Deploy Firebase Cloud Functions and set VITE_FUNCTIONS_BASE_URL (or VITE_FN_*) for static Hostinger builds, then refresh.'
              : 'Configure your backend environment variables to enable Meta Embedded Signup and webhooks.',
            icon: AlertCircle,
            tone: 'text-amber-600',
          };
        }
        return {
          title: statusLabel('configuration_required'),
          detail: `Configure ${config.missingEnvVars.length} server environment variable${
            config.missingEnvVars.length === 1 ? '' : 's'
          } to enable Meta Embedded Signup and webhooks.`,
          icon: AlertCircle,
          tone: 'text-amber-600',
        };
    }
  })();

  const StatusIcon = statusMeta.icon;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111816]">Dashboard</h1>
          <p className="text-sm text-[#4e5d56] mt-1">
            Overview of your connected WhatsApp Business numbers, contacts, and conversations.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => onNavigate('sender')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <Send className="w-4 h-4" />
            Send Message
          </button>
          <button
            type="button"
            onClick={() => onNavigate('accounts')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <Smartphone className="w-4 h-4" />
            Connect WhatsApp
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-3 p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-800">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Primary KPI row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          {
            label: 'Connected WhatsApp Numbers',
            value: summary ? summary.connectedAccounts : loading ? null : 0,
            meta: summary
              ? `${summary.totalAccounts} total account${summary.totalAccounts === 1 ? '' : 's'}`
              : loading
                ? 'Loading'
                : 'No data yet',
          },
          {
            label: 'Total Contacts',
            value: summary ? summary.totalContacts : loading ? null : 0,
            meta: 'Saved in CRM directory',
          },
          {
            label: 'Messages Sent',
            value: summary ? summary.messagesSent : loading ? null : 0,
            meta: 'Confirmed by Meta API',
          },
          {
            label: 'Received Messages',
            value: summary ? summary.messagesReceived : loading ? null : 0,
            meta: 'Ingested via Meta webhooks',
          },
        ].map((metric) => (
          <div
            key={metric.label}
            className="bg-white border border-[#e2e8e4] rounded-xl p-5 flex flex-col justify-between"
          >
            <span className="text-sm font-medium text-[#4e5d56]">{metric.label}</span>
            <div className="mt-3 flex items-baseline justify-between gap-2">
              {metric.value === null ? (
                <div className="h-9 w-16 rounded bg-[#eef2ef] animate-pulse" />
              ) : (
                <span className="text-3xl font-semibold tracking-tight text-[#111816] font-mono tabular-nums">
                  {metric.value.toLocaleString()}
                </span>
              )}
            </div>
            <span className="text-xs text-[#6c7c74] mt-2">{metric.meta}</span>
          </div>
        ))}
      </div>

      {/* Main split: Connection status & Recent conversations */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
        <section className="bg-white border border-[#e2e8e4] rounded-xl p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#111816]">WhatsApp Connection Status</h2>
            <div className="mt-4 flex items-start gap-3">
              <StatusIcon className={`w-5 h-5 shrink-0 mt-0.5 ${statusMeta.tone}`} />
              <div>
                <p className="text-sm font-semibold text-[#111816]">{statusMeta.title}</p>
                <p className="text-sm text-[#4e5d56] mt-1 leading-relaxed">{statusMeta.detail}</p>
              </div>
            </div>

            <div className="mt-6 pt-5 border-t border-[#e2e8e4] space-y-2.5 text-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#4e5d56]">Embedded Signup</span>
                <span
                  className={`font-medium ${
                    config?.embeddedSignupReady ? 'text-[#16a34a]' : 'text-[#4e5d56]'
                  }`}
                >
                  {!config
                    ? loading
                      ? 'Checking…'
                      : 'Unavailable'
                    : config.embeddedSignupReady
                      ? 'Ready'
                      : 'Needs credentials'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#4e5d56]">Webhooks</span>
                <span
                  className={`font-medium ${
                    config?.webhooksReady ? 'text-[#16a34a]' : 'text-[#4e5d56]'
                  }`}
                >
                  {!config
                    ? loading
                      ? 'Checking…'
                      : 'Unavailable'
                    : config.webhooksReady
                      ? 'Configured'
                      : 'Needs credentials'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#4e5d56]">Graph API Version</span>
                <span className="font-mono text-xs text-[#111816] tabular-nums">
                  {config?.graphApiVersion || '—'}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-[#e2e8e4] flex items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('accounts')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#16a34a] hover:text-[#15803d] cursor-pointer whitespace-nowrap"
            >
              Manage accounts
              <ArrowRight className="w-4 h-4" />
            </button>
            <span className="text-[#cbd5d0]" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="text-sm font-medium text-[#4e5d56] hover:text-[#111816] cursor-pointer whitespace-nowrap"
            >
              View setup
            </button>
          </div>
        </section>

        <section className="lg:col-span-2 bg-white border border-[#e2e8e4] rounded-xl flex flex-col">
          <div className="px-6 py-4 border-b border-[#e2e8e4] flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-[#111816]">Recent Conversations</h2>
            <button
              type="button"
              onClick={() => onNavigate('inbox')}
              className="inline-flex items-center gap-1 text-sm font-medium text-[#16a34a] hover:text-[#15803d] cursor-pointer whitespace-nowrap"
            >
              Open inbox
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {loading && !summary ? (
            <div className="p-6 space-y-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-12 rounded-lg bg-[#f2f6f3] animate-pulse" />
              ))}
            </div>
          ) : !summary || summary.recentConversations.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-12">
              <div className="w-11 h-11 rounded-full bg-[#f2f6f3] flex items-center justify-center mb-3">
                <MessageSquare className="w-5 h-5 text-[#6c7c74]" />
              </div>
              <p className="text-sm font-semibold text-[#111816]">No conversations yet</p>
              <p className="text-sm text-[#4e5d56] max-w-sm mt-1">
                Conversations appear here automatically once incoming Meta webhook messages arrive or
                a WhatsApp Cloud API message is accepted.
              </p>
              <div className="mt-5 flex items-center gap-3 flex-wrap justify-center">
                <button
                  type="button"
                  onClick={() => onNavigate('accounts')}
                  className="px-4 py-2 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Connect WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('contacts')}
                  className="px-4 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Add Contacts
                </button>
              </div>
            </div>
          ) : (
            <ul className="divide-y divide-[#e2e8e4]">
              {summary.recentConversations.map((conv) => (
                <li key={conv.id}>
                  <button
                    type="button"
                    onClick={() => onOpenConversation(conv)}
                    className="w-full px-6 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-[#f8faf9] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-9 h-9 rounded-full bg-[#e8f6ed] text-[#0b5d44] text-xs font-semibold flex items-center justify-center shrink-0">
                        {getInitials(conv.contactName)}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-[#111816] truncate">
                            {conv.contactName}
                          </span>
                          <span className="text-xs font-mono text-[#6c7c74] tabular-nums hidden sm:inline">
                            {conv.contactPhone}
                          </span>
                        </div>
                        <p className="text-xs text-[#4e5d56] truncate mt-0.5">
                          {conv.lastMessageText || statusLabel(conv.lastMessageDirection || '')}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-col items-end shrink-0 gap-1">
                      <span className="text-xs text-[#6c7c74] font-mono tabular-nums">
                        {formatShortTime(conv.lastMessageAt || conv.updatedAt)}
                      </span>
                      {conv.unreadCount > 0 && (
                        <span className="text-xs font-medium text-[#16a34a] tabular-nums">
                          {conv.unreadCount} unread
                        </span>
                      )}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
