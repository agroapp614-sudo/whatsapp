import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Webhook,
} from 'lucide-react';
import type {
  AccountStatus,
  ConfigStatus,
  EmbeddedSignupStartResponse,
  OnboardingMode,
  WhatsAppAccount,
} from '../types';
import { api, buildManualWebhookCallbackUrl, FN_VERIFY_WEBHOOK } from '../lib/api';
import { formatDateTime, statusLabel } from '../lib/format';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  ManualWhatsAppWizardModal,
  type WebhookSetupData,
} from '../components/ManualWhatsAppWizardModal';

interface WhatsAppAccountsPageProps {
  accounts: WhatsAppAccount[];
  config: ConfigStatus | null;
  loading: boolean;
  onRefresh: () => void;
}

interface FacebookSdkInstance {
  init: (opts: {
    appId: string;
    autoLogAppEvents: boolean;
    status: boolean;
    cookie: boolean;
    xfbml: boolean;
    version: string;
  }) => void;
  login: (
    callback: (response: { authResponse?: { code?: string } }) => void,
    options: Record<string, unknown>,
  ) => void;
}

declare global {
  interface Window {
    FB?: FacebookSdkInstance;
    fbAsyncInit?: () => void;
  }
}

let initializedSdkKey: string | null = null;
let pendingSdkPromise: Promise<FacebookSdkInstance> | null = null;

function initMetaSdkOnce(fb: FacebookSdkInstance, appId: string, version: string): void {
  const key = `${appId}:${version}`;
  if (initializedSdkKey === key) return;
  fb.init({
    appId,
    autoLogAppEvents: false,
    status: false,
    cookie: false,
    xfbml: false,
    version,
  });
  initializedSdkKey = key;
}

function loadMetaSdk(appId: string, version: string): Promise<FacebookSdkInstance> {
  if (window.FB) {
    initMetaSdkOnce(window.FB, appId, version);
    return Promise.resolve(window.FB);
  }
  if (pendingSdkPromise) {
    return pendingSdkPromise;
  }

  pendingSdkPromise = new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        pendingSdkPromise = null;
        reject(
          new Error(
            'Timed out loading the official Meta JavaScript SDK. Check if a browser blocker or network policy is blocking connect.facebook.net.',
          ),
        );
      }
    }, 12000);

    const finishResolve = (fb: FacebookSdkInstance) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      initMetaSdkOnce(fb, appId, version);
      resolve(fb);
    };

    const finishReject = (message: string) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      pendingSdkPromise = null;
      reject(new Error(message));
    };

    const existing = document.getElementById('facebook-jssdk');
    if (existing) {
      existing.remove();
    }

    window.fbAsyncInit = () => {
      if (window.FB) {
        finishResolve(window.FB);
      } else {
        finishReject('Meta JavaScript SDK initialized without FB global.');
      }
    };

    const script = document.createElement('script');
    script.id = 'facebook-jssdk';
    script.async = true;
    script.defer = true;
    script.crossOrigin = 'anonymous';
    script.src = 'https://connect.facebook.net/en_US/sdk.js';
    script.onerror = () =>
      finishReject('Could not load https://connect.facebook.net/en_US/sdk.js.');
    document.body.appendChild(script);
  });

  return pendingSdkPromise;
}

function statusTextClass(status: AccountStatus): string {
  switch (status) {
    case 'connected':
      return 'text-[#16a34a]';
    case 'authorizing':
      return 'text-sky-700';
    case 'waiting_verification':
    case 'registration_pending':
    case 'webhook_pending':
    case 'configuration_required':
      return 'text-amber-700';
    case 'failed':
      return 'text-red-700';
    default:
      return 'text-[#4e5d56]';
  }
}

export function WhatsAppAccountsPage({
  accounts,
  config,
  loading,
  onRefresh,
}: WhatsAppAccountsPageProps) {
  const [onboardingMode, setOnboardingMode] = useState<OnboardingMode>('coexistence');
  const [authorizing, setAuthorizing] = useState(false);
  const [lastAttemptState, setLastAttemptState] = useState<AccountStatus | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<WhatsAppAccount | null>(null);
  const [disconnectBusy, setDisconnectBusy] = useState(false);
  const [registerTarget, setRegisterTarget] = useState<WhatsAppAccount | null>(null);
  const [pinValue, setPinValue] = useState('');
  const [registerBusy, setRegisterBusy] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [manualWizardOpen, setManualWizardOpen] = useState(false);
  const [resumeWebhookSetup, setResumeWebhookSetup] = useState<WebhookSetupData | null>(null);

  const [signupTrace, setSignupTrace] = useState<{
    configId: string;
    appId: string;
    graphApiVersion: string;
    embeddedSignupVersion: string;
    onboardingMode: OnboardingMode;
    events: string[];
    authCodeReceived: boolean | null;
  } | null>(null);

  const sessionDataRef = useRef<{
    wabaId?: string;
    phoneNumberId?: string;
    businessPortfolioId?: string;
    isOnBizAppEvent?: boolean;
  } | null>(null);

  const eventCountRef = useRef(0);
  const preparedStartRef = useRef<EmbeddedSignupStartResponse | null>(null);

  const appendTraceEvent = (label: string) => {
    eventCountRef.current += 1;
    setSignupTrace((prev) =>
      prev ? { ...prev, events: [...prev.events.slice(-9), label] } : prev,
    );
  };

  // Pre-load the official Meta JS SDK once and keep a fresh single-use state nonce ready
  // so FB.login() runs synchronously inside the user's click gesture.
  useEffect(() => {
    if (!config?.embeddedSignupReady || !config.metaAppId) return;
    let cancelled = false;

    void loadMetaSdk(config.metaAppId, config.graphApiVersion).catch(() => {
      // Handled with a clear user message if the user clicks Connect.
    });

    preparedStartRef.current = null;
    void api
      .startEmbeddedSignup(onboardingMode)
      .then((res) => {
        if (!cancelled) {
          preparedStartRef.current = res;
        }
      })
      .catch(() => {
        // Refetched on click if needed.
      });

    return () => {
      cancelled = true;
    };
  }, [config?.embeddedSignupReady, config?.metaAppId, config?.graphApiVersion, onboardingMode]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const isFacebookOrigin =
        event.origin === 'https://facebook.com' ||
        (event.origin.startsWith('https://') && event.origin.endsWith('.facebook.com'));
      if (!isFacebookOrigin) {
        return;
      }

      try {
        const payload =
          typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (!payload || payload.type !== 'WA_EMBEDDED_SIGNUP') return;

        if (
          payload.event === 'FINISH' ||
          payload.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' ||
          payload.event === 'FINISH_ONLY_WABA'
        ) {
          const data = payload.data || {};
          const wabaId =
            typeof data.waba_id === 'string'
              ? data.waba_id
              : Array.isArray(data.messaging_account_ids) &&
                  typeof data.messaging_account_ids[0] === 'string'
                ? data.messaging_account_ids[0]
                : undefined;
          const phoneNumberId =
            typeof data.phone_number_id === 'string' ? data.phone_number_id : undefined;
          const businessPortfolioId =
            typeof data.business_id === 'string' ? data.business_id : undefined;

          appendTraceEvent(
            `${payload.event} (waba: ${wabaId || 'none'}, phone: ${phoneNumberId || 'none'})`,
          );

          sessionDataRef.current = {
            wabaId,
            phoneNumberId,
            businessPortfolioId,
            isOnBizAppEvent: payload.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING',
          };
        } else if (payload.event === 'CANCEL') {
          const step =
            typeof payload.data?.current_step === 'string' ? payload.data.current_step : '';
          appendTraceEvent(step ? `CANCEL (step: ${step})` : 'CANCEL');
          setAuthorizing(false);
          setLastAttemptState('not_connected');
          setFeedback({
            type: 'warning',
            text: step
              ? `Meta Embedded Signup was closed before completion (step: ${step}). No account was connected.`
              : 'Meta Embedded Signup was cancelled before completion. No account was connected.',
          });
        } else if (payload.event === 'ERROR') {
          const message =
            typeof payload.data?.error_message === 'string'
              ? payload.data.error_message
              : 'Meta Embedded Signup reported an error.';
          appendTraceEvent(`ERROR (${message})`);
          setAuthorizing(false);
          setLastAttemptState('failed');
          setFeedback({ type: 'error', text: message });
        } else if (typeof payload.event === 'string') {
          appendTraceEvent(payload.event);
        }
      } catch {
        // Ignore unrelated postMessage payloads.
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const currentFlowStatus: AccountStatus = authorizing
    ? 'authorizing'
    : !config?.embeddedSignupReady
      ? 'configuration_required'
      : lastAttemptState || (accounts.some((a) => a.status === 'connected') ? 'connected' : 'not_connected');

  const refreshPreparedStart = (mode: OnboardingMode) => {
    preparedStartRef.current = null;
    if (!config?.embeddedSignupReady) return;
    void api
      .startEmbeddedSignup(mode)
      .then((res) => {
        preparedStartRef.current = res;
      })
      .catch(() => undefined);
  };

  const launchPopup = (fb: FacebookSdkInstance, start: EmbeddedSignupStartResponse) => {
    eventCountRef.current = 0;
    setSignupTrace({
      configId: start.configId,
      appId: start.appId,
      graphApiVersion: start.graphApiVersion,
      embeddedSignupVersion: start.embeddedSignupVersion,
      onboardingMode: start.onboardingMode,
      events: [],
      authCodeReceived: null,
    });

    fb.login(
      (response) => {
        const code = response?.authResponse?.code;
        setSignupTrace((prev) => (prev ? { ...prev, authCodeReceived: Boolean(code) } : prev));
        if (!code) {
          setAuthorizing(false);
          setLastAttemptState('not_connected');
          refreshPreparedStart(start.onboardingMode);
          setFeedback({
            type: 'warning',
            text: 'The Facebook authorization popup closed without returning an authorization code. No account was connected.',
          });
          return;
        }

        void (async () => {
          // Allow FINISH postMessage event to arrive if fired slightly after login callback
          if (!sessionDataRef.current) {
            await new Promise((resolve) => setTimeout(resolve, 900));
          }

          if (eventCountRef.current === 0) {
            appendTraceEvent('NO_WA_EMBEDDED_SIGNUP_EVENT_RECEIVED');
          }

          const session = sessionDataRef.current || {};
          try {
            const result = await api.exchangeEmbeddedSignup({
              state: start.state,
              code,
              wabaId: session.wabaId,
              phoneNumberId: session.phoneNumberId,
              businessPortfolioId: session.businessPortfolioId,
              onboardingMode: start.onboardingMode,
              isOnBizAppEvent: session.isOnBizAppEvent,
            });
            setAuthorizing(false);
            setLastAttemptState(result.account.status);
            if (result.account.status === 'connected') {
              setFeedback({
                type: 'success',
                text: `Verified and connected ${result.account.displayPhoneNumber} (${result.account.wabaName}).`,
              });
            } else {
              setFeedback({
                type: 'warning',
                text:
                  result.warning ||
                  `Account saved with status "${statusLabel(result.account.status)}". Complete the remaining step below before sending messages.`,
              });
            }
            onRefresh();
          } catch (err) {
            setAuthorizing(false);
            setLastAttemptState('failed');
            setFeedback({
              type: 'error',
              text:
                err instanceof Error
                  ? err.message
                  : 'Server failed to verify the Meta Embedded Signup authorization.',
            });
          } finally {
            refreshPreparedStart(start.onboardingMode);
          }
        })();
      },
      {
        config_id: start.configId,
        response_type: 'code',
        override_default_response_type: true,
        extras: start.extras,
      },
    );
  };

  const handleConnectWithFacebook = () => {
    setFeedback(null);

    if (!config?.embeddedSignupReady || !config.metaAppId) {
      setLastAttemptState('configuration_required');
      const missing =
        config?.missingEnvVars.join(', ') || 'META_APP_SECRET, META_CONFIG_ID, META_WEBHOOK_VERIFY';
      setFeedback({
        type: 'warning',
        text: `Missing required server environment variables: ${missing}. Add them securely on the server before launching Meta Embedded Signup.`,
      });
      return;
    }

    sessionDataRef.current = null;
    setAuthorizing(true);
    setLastAttemptState('authorizing');

    // Fast synchronous path preserves user gesture so browsers never cancel Meta's popup/fetch
    const readyStart = preparedStartRef.current;
    if (window.FB && readyStart && readyStart.onboardingMode === onboardingMode) {
      preparedStartRef.current = null;
      initMetaSdkOnce(window.FB, readyStart.appId, readyStart.graphApiVersion);
      launchPopup(window.FB, readyStart);
      return;
    }

    void (async () => {
      try {
        const start =
          readyStart && readyStart.onboardingMode === onboardingMode
            ? readyStart
            : await api.startEmbeddedSignup(onboardingMode);
        preparedStartRef.current = null;
        const fb = await loadMetaSdk(start.appId, start.graphApiVersion);
        launchPopup(fb, start);
      } catch (err) {
        setAuthorizing(false);
        setLastAttemptState('failed');
        refreshPreparedStart(onboardingMode);
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Unable to start Meta Embedded Signup.',
        });
      }
    })();
  };

  const handleConfirmDisconnect = async () => {
    if (!disconnectTarget) return;
    setDisconnectBusy(true);
    try {
      await api.disconnectAccount(disconnectTarget.id);
      setFeedback({
        type: 'success',
        text: `Disconnected ${disconnectTarget.displayPhoneNumber} from this CRM.`,
      });
      setDisconnectTarget(null);
      onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to disconnect account.',
      });
    } finally {
      setDisconnectBusy(false);
    }
  };

  const handleRegisterPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!registerTarget) return;
    if (!/^[0-9]{6}$/.test(pinValue.trim())) {
      setFeedback({ type: 'error', text: 'Enter a valid 6-digit two-step verification PIN.' });
      return;
    }
    setRegisterBusy(true);
    try {
      const result = await api.registerAccount(registerTarget.id, pinValue.trim());
      if (result.account.status === 'connected') {
        setFeedback({
          type: 'success',
          text: `Registered and verified ${result.account.displayPhoneNumber} with Meta Cloud API.`,
        });
      } else {
        setFeedback({
          type: 'warning',
          text:
            result.warning ||
            `Phone registration succeeded. Current status: ${statusLabel(result.account.status)}.`,
        });
      }
      setRegisterTarget(null);
      setPinValue('');
      onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Phone number registration failed.',
      });
    } finally {
      setRegisterBusy(false);
    }
  };

  const handleRetryWebhook = async (account: WhatsAppAccount) => {
    setActionBusyId(account.id);
    setFeedback(null);
    try {
      const res = await api.subscribeAccountWebhook(account.id);
      setFeedback({
        type: res.account.status === 'connected' ? 'success' : 'warning',
        text:
          res.warning ||
          (res.account.webhookSubscribed
            ? `Webhook subscription verified for ${res.account.displayPhoneNumber}.`
            : `Webhook subscription still pending for ${res.account.displayPhoneNumber}.`),
      });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Webhook subscription retry failed.',
      });
      onRefresh();
    } finally {
      setActionBusyId(null);
    }
  };

  const handleVerifyAccount = async (account: WhatsAppAccount) => {
    setActionBusyId(account.id);
    setFeedback(null);
    try {
      if (account.connectionType === 'manual' || FN_VERIFY_WEBHOOK) {
        const res = await api.verifyManualWebhook(account.id);
        setFeedback({
          type: res.ok ? 'success' : res.error ? 'error' : 'warning',
          text:
            res.error ||
            res.message ||
            `${account.displayPhoneNumber}: ${res.status || (res.ok ? 'Connected' : 'Webhook Setup Pending')}.`,
        });
        onRefresh();
        return;
      }

      const res = await api.verifyAccount(account.id);
      setFeedback({
        type: res.account.status === 'connected' ? 'success' : 'warning',
        text:
          res.warning ||
          `Verified ${res.account.displayPhoneNumber}: ${statusLabel(res.account.status)}.`,
      });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Live connection check failed.',
      });
      onRefresh();
    } finally {
      setActionBusyId(null);
    }
  };

  const handleOpenManualWizard = () => {
    setFeedback(null);
    setResumeWebhookSetup(null);
    setManualWizardOpen(true);
  };

  const handleResumeWebhookSetup = async (account: WhatsAppAccount) => {
    setActionBusyId(account.id);
    setFeedback(null);
    try {
      const setup = await api.getManualWebhookSetup(account.id);
      setResumeWebhookSetup({
        accountId: setup.accountId,
        callbackUrl: buildManualWebhookCallbackUrl(setup.callbackUrl),
        callbackUrlWarning: setup.callbackUrlWarning,
        verifyToken: setup.verifyToken,
        displayPhoneNumber: account.displayPhoneNumber,
        inboxName: account.inboxName || account.wabaName,
      });
      setManualWizardOpen(true);
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to load webhook setup details for this account.',
      });
    } finally {
      setActionBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111816]">
            WhatsApp Accounts
          </h1>
          <p className="text-sm text-[#4e5d56] mt-1">
            Connect customer WhatsApp Business accounts through the official Meta Embedded Signup{' '}
            {config?.embeddedSignupVersion || 'v4'} flow.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className={`text-sm font-medium whitespace-nowrap ${statusTextClass(currentFlowStatus)}`}>
            {statusLabel(currentFlowStatus)}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap min-h-[40px]"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-3 p-4 rounded-xl border text-sm ${
            feedback.type === 'success'
              ? 'bg-[#eefaf2] border-[#b7e4c7] text-[#0b5d44]'
              : feedback.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span className="break-words">{feedback.text}</span>
        </div>
      )}

      {/* Official Meta Embedded Signup v4 Panel */}
      <section className="bg-white border border-[#e2e8e4] rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <h2 className="text-base font-semibold text-[#111816]">
              Connect with Meta Embedded Signup ({config?.embeddedSignupVersion || 'v4'})
            </h2>
            <p className="text-sm text-[#4e5d56] leading-relaxed">
              Customers authorize via Facebook Login for Business, choose or create a Meta Business
              Portfolio and WhatsApp Business Account, verify their phone number directly with Meta,
              and return only after server-side verification completes.
            </p>
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#f2f6f3] rounded-lg">
              <button
                type="button"
                onClick={() => setOnboardingMode('new_number')}
                disabled={authorizing}
                className={`px-3.5 py-2 text-sm font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                  onboardingMode === 'new_number'
                    ? 'bg-white text-[#111816] shadow-xs'
                    : 'text-[#4e5d56] hover:text-[#111816]'
                }`}
              >
                New Business Number
              </button>
              <button
                type="button"
                onClick={() => setOnboardingMode('coexistence')}
                disabled={authorizing}
                className={`px-3.5 py-2 text-sm font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                  onboardingMode === 'coexistence'
                    ? 'bg-white text-[#111816] shadow-xs'
                    : 'text-[#4e5d56] hover:text-[#111816]'
                }`}
              >
                Existing WhatsApp Business App / Coexistence
              </button>
            </div>
            <p className="text-xs text-[#607068] leading-relaxed">
              {onboardingMode === 'new_number'
                ? 'Select or create a Meta Business Portfolio and WABA, add a new phone number, complete SMS/voice verification in Meta, then register with a 6-digit PIN within 14 days.'
                : 'Uses official featureType "whatsapp_business_app_onboarding". Meta checks eligibility and handles any required QR/code linking step inside the popup. Personal WhatsApp Messenger numbers are not eligible for Coexistence.'}
            </p>
          </div>

          <div className="shrink-0 flex flex-col sm:items-end gap-2">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <button
                type="button"
                onClick={handleConnectWithFacebook}
                disabled={authorizing || !config?.embeddedSignupReady}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] transition-colors cursor-pointer disabled:bg-[#9cb5a5] disabled:cursor-not-allowed whitespace-nowrap min-h-[42px]"
              >
                <Smartphone className="w-4 h-4" />
                {authorizing ? 'Authorization in Progress…' : 'Connect with Facebook'}
              </button>
              <button
                type="button"
                onClick={handleOpenManualWizard}
                disabled={authorizing}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap min-h-[42px]"
              >
                <KeyRound className="w-4 h-4 text-[#4e5d56]" />
                Connect Manually (API Credentials)
              </button>
            </div>
            {!config ? (
              <span className="text-xs text-[#607068] text-right max-w-xs">
                Checking server configuration…
              </span>
            ) : !config.embeddedSignupReady ? (
              <span className="text-xs text-amber-700 text-right max-w-xs">
                Embedded Signup missing: {config.missingEnvVars.join(', ')}
              </span>
            ) : null}
          </div>
        </div>

        {config && !config.embeddedSignupReady && (
          <div className="mt-5 pt-5 border-t border-[#e2e8e4] space-y-3">
            <p className="text-sm font-medium text-[#111816]">
              Configuration Required: set missing server environment variables
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {[
                {
                  key: 'META_APP_ID',
                  ok: config.configured.appId,
                  where: config.metaAppId
                    ? `Active App ID: ${config.metaAppId} (public identifier)`
                    : 'Meta App Dashboard → App Settings → Basic → App ID',
                },
                {
                  key: 'META_APP_SECRET',
                  ok: config.configured.appSecret,
                  where: 'Meta App Dashboard → App Settings → Basic → App Secret (server only)',
                },
                {
                  key: 'META_CONFIG_ID',
                  ok: config.configured.configId,
                  where: config.metaConfigId
                    ? `Active Configuration ID: ${config.metaConfigId} (Embedded Signup v4)`
                    : 'Meta App Dashboard → Facebook Login for Business → Configurations (Embedded Signup v4)',
                },
                {
                  key: 'META_WEBHOOK_VERIFY',
                  ok: config.configured.webhookVerify,
                  where:
                    'Your secret string matching WhatsApp → Configuration → Webhook Verify Token',
                },
              ].map((item) => (
                <div
                  key={item.key}
                  className="p-3 rounded-lg bg-[#f8faf9] border border-[#e2e8e4] flex flex-col gap-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-medium text-[#111816]">{item.key}</span>
                    <span className={item.ok ? 'text-[#16a34a] font-medium' : 'text-amber-700 font-medium'}>
                      {item.ok ? 'Configured' : 'Missing'}
                    </span>
                  </div>
                  <span className="text-[#607068]">{item.where}</span>
                </div>
              ))}
            </div>
            <p className="text-xs text-[#607068] leading-relaxed">
              Running locally? Create a <span className="font-mono">.env</span> (or{' '}
              <span className="font-mono">.env.local</span>) file next to{' '}
              <span className="font-mono">package.json</span>, add the missing keys above (use{' '}
              <span className="font-mono">Settings → Copy .env</span>), and restart{' '}
              <span className="font-mono">npm run dev</span>.
            </p>
          </div>
        )}

        {signupTrace && (
          <div className="mt-5 pt-4 border-t border-[#e2e8e4] text-xs space-y-2">
            <div className="font-medium text-[#111816]">Latest Embedded Signup Launch Trace</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 font-mono text-[#4e5d56] tabular-nums">
              <div>App ID: {signupTrace.appId}</div>
              <div>Config ID: {signupTrace.configId}</div>
              <div>
                Version: ES {signupTrace.embeddedSignupVersion} / Graph {signupTrace.graphApiVersion}
              </div>
              <div>
                Auth code:{' '}
                {signupTrace.authCodeReceived === null
                  ? 'waiting…'
                  : signupTrace.authCodeReceived
                    ? 'received'
                    : 'none'}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[#f8faf9] border border-[#e2e8e4] font-mono text-[#4e5d56] break-words">
              Events:{' '}
              {signupTrace.events.length > 0
                ? signupTrace.events.join(' → ')
                : 'waiting for WA_EMBEDDED_SIGNUP postMessage…'}
            </div>
          </div>
        )}
      </section>

      {/* Connected Accounts List */}
      <section className="bg-white border border-[#e2e8e4] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#e2e8e4] flex items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-[#111816]">Connected Accounts</h2>
          <span className="text-xs font-mono text-[#6c7c74] tabular-nums">
            {accounts.length} account{accounts.length === 1 ? '' : 's'}
          </span>
        </div>

        {loading && accounts.length === 0 ? (
          <div className="p-6 space-y-3">
            {[0, 1].map((i) => (
              <div key={i} className="h-14 rounded-lg bg-[#f2f6f3] animate-pulse" />
            ))}
          </div>
        ) : accounts.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <div className="w-11 h-11 rounded-full bg-[#f2f6f3] flex items-center justify-center mx-auto mb-3">
              <Smartphone className="w-5 h-5 text-[#6c7c74]" />
            </div>
            <p className="text-sm font-semibold text-[#111816]">No WhatsApp accounts connected</p>
            <p className="text-sm text-[#4e5d56] max-w-md mx-auto mt-1">
              Accounts appear here only after a real Meta Embedded Signup authorization or Manual
              Cloud API credential check is verified by the backend.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#e2e8e4] bg-[#f8faf9] text-xs font-medium text-[#4e5d56]">
                  <th className="py-3 px-6 whitespace-nowrap">Phone & Display Name</th>
                  <th className="py-3 px-4 whitespace-nowrap">Business / WABA</th>
                  <th className="py-3 px-4 whitespace-nowrap">Asset IDs</th>
                  <th className="py-3 px-4 whitespace-nowrap">Type</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-6 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e2e8e4] text-sm">
                {accounts.map((account) => {
                  const busy = actionBusyId === account.id;
                  return (
                    <tr key={account.id} className="hover:bg-[#f8faf9] align-top">
                      <td className="py-3.5 px-6 whitespace-nowrap">
                        <div className="font-mono font-medium text-[#111816] tabular-nums">
                          {account.displayPhoneNumber}
                        </div>
                        <div className="text-xs text-[#607068] mt-0.5">
                          {account.verifiedName || 'Unverified display name'}
                        </div>
                        {account.inboxName && (
                          <div className="text-xs font-medium text-[#0b5d44] mt-0.5">
                            Inbox: {account.inboxName}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-[#111816]">{account.wabaName}</div>
                        <div className="text-xs text-[#607068] mt-0.5">
                          {account.businessPortfolioName
                            ? `${account.businessPortfolioName} · `
                            : ''}
                          {account.connectionType === 'manual'
                            ? `Webhook ${account.webhookStatus === 'verified' ? 'verified' : 'pending'}`
                            : `Webhook ${account.webhookSubscribed ? 'subscribed' : 'pending'}`}
                        </div>
                        <div className="text-xs text-[#607068] mt-0.5 font-mono tabular-nums">
                          Updated {formatDateTime(account.updatedAt)}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-[#4e5d56] tabular-nums whitespace-nowrap">
                        {account.businessPortfolioId && (
                          <div>Portfolio: {account.businessPortfolioId}</div>
                        )}
                        <div>WABA: {account.wabaId}</div>
                        <div>Phone ID: {account.phoneNumberId}</div>
                        <div className="text-[#6c7c74]">Ref: {account.tokenRef}</div>
                      </td>
                      <td className="py-3.5 px-4 text-[#4e5d56] whitespace-nowrap text-xs">
                        {account.connectionType === 'manual' ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#f2f6f3] border border-[#e2e8e4] text-[#111816] font-medium">
                            Manual API
                          </span>
                        ) : account.onboardingMode === 'coexistence' ? (
                          'Coexistence'
                        ) : (
                          'New Number'
                        )}
                        {account.isOnBizApp === true && (
                          <div className="text-[#607068] mt-0.5">Active on Biz App</div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 max-w-xs">
                        <div className={`font-medium text-xs ${statusTextClass(account.status)}`}>
                          {statusLabel(account.status)}
                        </div>
                        {!account.hasServerToken && (
                          <div className="text-xs text-amber-700 mt-0.5">
                            Token not active in server memory
                          </div>
                        )}
                        {account.lastError && (
                          <div className="text-xs text-[#607068] mt-1 break-words leading-snug">
                            {account.lastError}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-6 text-right whitespace-nowrap">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {account.status === 'registration_pending' &&
                            account.onboardingMode === 'new_number' && (
                              <button
                                type="button"
                                disabled={busy || !account.hasServerToken}
                                onClick={() => {
                                  setRegisterTarget(account);
                                  setPinValue('');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0b5d44] bg-[#e8f6ed] rounded-md hover:bg-[#d7f0df] cursor-pointer disabled:opacity-50"
                              >
                                <KeyRound className="w-3.5 h-3.5" />
                                Register PIN
                              </button>
                            )}
                          {account.status === 'webhook_pending' &&
                            account.connectionType === 'manual' && (
                              <button
                                type="button"
                                disabled={busy || !account.hasServerToken}
                                onClick={() => handleResumeWebhookSetup(account)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0b5d44] bg-[#e8f6ed] rounded-md hover:bg-[#d7f0df] cursor-pointer disabled:opacity-50"
                              >
                                <Webhook className="w-3.5 h-3.5" />
                                Complete Webhook
                              </button>
                            )}
                          {account.status === 'webhook_pending' &&
                            account.connectionType !== 'manual' && (
                              <button
                                type="button"
                                disabled={busy || !account.hasServerToken}
                                onClick={() => handleRetryWebhook(account)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0b5d44] bg-[#e8f6ed] rounded-md hover:bg-[#d7f0df] cursor-pointer disabled:opacity-50"
                              >
                                <Webhook className="w-3.5 h-3.5" />
                                Retry Webhook
                              </button>
                            )}
                          <button
                            type="button"
                            disabled={busy || !account.hasServerToken}
                            onClick={() => handleVerifyAccount(account)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-md hover:bg-[#f4f7f5] cursor-pointer disabled:opacity-50"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            {busy ? 'Checking…' : 'Verify'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setDisconnectTarget(account)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white border border-[#e2e8e4] rounded-md hover:bg-red-50 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Disconnect
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(disconnectTarget)}
        title="Disconnect WhatsApp account?"
        description={
          disconnectTarget
            ? `Remove ${disconnectTarget.displayPhoneNumber} (${disconnectTarget.wabaName}) and purge its encrypted server-side credentials from this CRM. You can reconnect anytime via Embedded Signup or Manual API Credentials.`
            : ''
        }
        confirmLabel="Disconnect account"
        destructive
        busy={disconnectBusy}
        onConfirm={handleConfirmDisconnect}
        onCancel={() => setDisconnectTarget(null)}
      />

      {registerTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleRegisterPin}
            className="w-full max-w-md bg-white border border-[#e2e8e4] rounded-xl shadow-lg p-6"
          >
            <h2 className="text-lg font-semibold text-[#111816]">Register phone number</h2>
            <p className="text-sm text-[#4e5d56] mt-1">
              Enter the 6-digit two-step verification PIN for{' '}
              <span className="font-mono text-[#111816]">{registerTarget.displayPhoneNumber}</span>{' '}
              to complete Cloud API registration with Meta. (Must be completed within 14 days of
              Embedded Signup.)
            </p>
            <div className="mt-4">
              <label
                htmlFor="reg-pin-input"
                className="block text-sm font-medium text-[#111816] mb-1.5"
              >
                6-digit PIN
              </label>
              <input
                id="reg-pin-input"
                type="password"
                inputMode="numeric"
                maxLength={6}
                pattern="[0-9]{6}"
                value={pinValue}
                onChange={(e) => setPinValue(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                required
                className="w-full px-3.5 py-2 text-sm font-mono border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/30 focus:border-[#16a34a]"
              />
            </div>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setRegisterTarget(null)}
                disabled={registerBusy}
                className="px-4 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f8faf9] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={registerBusy || pinValue.length !== 6}
                className="px-4 py-2 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] cursor-pointer disabled:opacity-50"
              >
                {registerBusy ? 'Registering…' : 'Register'}
              </button>
            </div>
          </form>
        </div>
      )}
      <ManualWhatsAppWizardModal
        open={manualWizardOpen}
        initialWebhookSetup={resumeWebhookSetup}
        onClose={() => {
          setManualWizardOpen(false);
          setResumeWebhookSetup(null);
        }}
        onAccountChanged={(msg) => {
          if (msg) {
            setFeedback(msg);
          }
          onRefresh();
        }}
      />
    </div>
  );
}
