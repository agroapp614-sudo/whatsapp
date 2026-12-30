import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  RefreshCw,
  Send,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import type {
  ApprovedTemplate,
  Contact,
  ImportedRecipient,
  NavSection,
  SendHistoryItem,
  SendResultItem,
  WhatsAppAccount,
} from '../types';
import { api } from '../lib/api';
import { downloadCsv } from '../lib/importNumbers';
import {
  formatDateTime,
  isValidE164,
  normalizePhoneClient,
  statusLabel,
} from '../lib/format';
import { ImportNumbersModal } from '../components/ImportNumbersModal';

interface PreselectedTemplate {
  name: string;
  language: string;
  accountId: string;
}

interface VariableMapping {
  source: string; // 'static' | 'name' | column name from imported CSV/Excel
  staticValue: string;
}

interface MessageSenderPageProps {
  accounts: WhatsAppAccount[];
  contacts: Contact[];
  history: SendHistoryItem[];
  preselectedPhones: string[];
  onClearPreselected: () => void;
  importedRecipients?: ImportedRecipient[];
  importedVarColumns?: string[];
  importedFileName?: string;
  onLoadImported?: (
    recipients: ImportedRecipient[],
    varColumns: string[],
    fileName: string,
  ) => void;
  onClearImported?: () => void;
  preselectedTemplate?: PreselectedTemplate | null;
  onClearPreselectedTemplate?: () => void;
  preselectedText?: string;
  onClearPreselectedText?: () => void;
  onAfterSend: () => void;
  onNavigate: (section: NavSection) => void;
}

interface ResolvedRecipient {
  phone: string;
  name?: string;
  vars?: Record<string, string>;
}

function buildDefaultMappings(
  variableCount: number,
  varColumns: string[],
  existing?: Record<number, VariableMapping>,
): Record<number, VariableMapping> {
  const next: Record<number, VariableMapping> = {};
  for (let i = 0; i < variableCount; i++) {
    if (existing?.[i]) {
      next[i] = existing[i];
      continue;
    }
    const targetName = `var${i + 1}`;
    const matchedCol = varColumns.find((c) => c.trim().toLowerCase() === targetName);
    if (matchedCol) {
      next[i] = { source: matchedCol, staticValue: '' };
    } else {
      next[i] = { source: 'static', staticValue: '' };
    }
  }
  return next;
}

function resolveParamForRecipient(
  mapping: VariableMapping | undefined,
  recipient: ResolvedRecipient | undefined,
): string {
  if (!mapping) return '';
  if (mapping.source === 'static') {
    return mapping.staticValue;
  }
  if (mapping.source === 'name') {
    return recipient?.name || mapping.staticValue || '';
  }
  return recipient?.vars?.[mapping.source] || mapping.staticValue || '';
}

export function MessageSenderPage({
  accounts,
  contacts,
  history,
  preselectedPhones,
  onClearPreselected,
  importedRecipients = [],
  importedVarColumns = [],
  importedFileName = '',
  onLoadImported,
  onClearImported,
  preselectedTemplate = null,
  onClearPreselectedTemplate,
  preselectedText = '',
  onClearPreselectedText,
  onAfterSend,
  onNavigate,
}: MessageSenderPageProps) {
  const connectedAccounts = useMemo(
    () => accounts.filter((a) => a.status === 'connected'),
    [accounts],
  );

  const [accountId, setAccountId] = useState<string>('');
  const [manualPhone, setManualPhone] = useState('');
  const [selectedContactPhones, setSelectedContactPhones] = useState<string[]>([]);
  const [contactFilter, setContactFilter] = useState('');
  const [mode, setMode] = useState<'text' | 'template'>('text');
  const [textBody, setTextBody] = useState('');
  const [templates, setTemplates] = useState<ApprovedTemplate[]>([]);
  const [isTestNumber, setIsTestNumber] = useState(false);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [templatesError, setTemplatesError] = useState<string | null>(null);
  const [selectedTemplateKey, setSelectedTemplateKey] = useState('');
  const [variableMappings, setVariableMappings] = useState<Record<number, VariableMapping>>({});
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [localImported, setLocalImported] = useState<{
    recipients: ImportedRecipient[];
    varColumns: string[];
    fileName: string;
  }>({ recipients: [], varColumns: [], fileName: '' });
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [lastResults, setLastResults] = useState<SendResultItem[] | null>(null);

  const pendingTemplateRef = useRef<PreselectedTemplate | null>(null);

  const effectiveImported =
    onLoadImported && importedRecipients.length > 0
      ? importedRecipients
      : localImported.recipients;
  const effectiveVarColumns =
    onLoadImported && importedRecipients.length > 0
      ? importedVarColumns
      : localImported.varColumns;
  const effectiveFileName =
    onLoadImported && importedRecipients.length > 0
      ? importedFileName
      : localImported.fileName;

  useEffect(() => {
    if (!accountId && connectedAccounts.length > 0) {
      setAccountId(connectedAccounts[0].id);
    } else if (accountId && !accounts.some((a) => a.id === accountId)) {
      setAccountId(connectedAccounts[0]?.id || '');
    }
  }, [accountId, accounts, connectedAccounts]);

  useEffect(() => {
    if (preselectedPhones.length > 0) {
      setSelectedContactPhones(Array.from(new Set(preselectedPhones)));
      onClearPreselected();
    }
  }, [preselectedPhones, onClearPreselected]);

  useEffect(() => {
    if (!preselectedTemplate) return;
    pendingTemplateRef.current = preselectedTemplate;
    setMode('template');
    if (preselectedTemplate.accountId) {
      setAccountId(preselectedTemplate.accountId);
    }
    onClearPreselectedTemplate?.();
  }, [preselectedTemplate, onClearPreselectedTemplate]);

  useEffect(() => {
    if (!preselectedText) return;
    setMode('text');
    setTextBody(preselectedText);
    onClearPreselectedText?.();
  }, [preselectedText, onClearPreselectedText]);

  const loadTemplates = async (targetAccountId: string) => {
    if (!targetAccountId) return;
    setTemplatesLoading(true);
    setTemplatesError(null);
    try {
      const res = await api.getApprovedTemplates(targetAccountId);
      const testFlag = Boolean(res.isTestNumber);
      const approvedList = (res.templates || []).filter(
        (t) => typeof t.status === 'string' && t.status.toUpperCase() === 'APPROVED',
      );
      setIsTestNumber(testFlag);
      setTemplates(approvedList);

      const pending = pendingTemplateRef.current;
      let chosen: ApprovedTemplate | undefined;
      if (pending) {
        chosen = approvedList.find(
          (t) => t.name === pending.name && t.language === pending.language,
        );
        if (!chosen) {
          setTemplatesError(
            `Template "${pending.name}" (${pending.language}) is not APPROVED by Meta yet. Check its live status in Templates → Verified Templates.`,
          );
        }
        pendingTemplateRef.current = null;
      }
      if (!chosen) {
        chosen = approvedList.find((t) => !(t.name === 'hello_world' && !testFlag));
      }

      if (chosen) {
        setSelectedTemplateKey(`${chosen.name}::${chosen.language}`);
        setVariableMappings(buildDefaultMappings(chosen.variableCount, effectiveVarColumns));
      } else {
        setSelectedTemplateKey('');
        setVariableMappings({});
      }
    } catch (err) {
      setTemplates([]);
      setSelectedTemplateKey('');
      setVariableMappings({});
      setTemplatesError(
        err instanceof Error ? err.message : 'Unable to fetch approved templates from Meta.',
      );
    } finally {
      setTemplatesLoading(false);
    }
  };

  useEffect(() => {
    if (mode === 'template' && accountId) {
      void loadTemplates(accountId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, accountId]);

  const activeTemplate = useMemo(() => {
    const [name, language] = selectedTemplateKey.split('::');
    return templates.find((t) => t.name === name && t.language === language) || null;
  }, [templates, selectedTemplateKey]);

  const activeTemplateDisabled = Boolean(
    activeTemplate && activeTemplate.name === 'hello_world' && !isTestNumber,
  );

  // When imported var columns change, auto-map empty static slots to matching var1/var2 columns
  useEffect(() => {
    if (!activeTemplate || activeTemplate.variableCount === 0) return;
    setVariableMappings((prev) =>
      buildDefaultMappings(activeTemplate.variableCount, effectiveVarColumns, prev),
    );
  }, [activeTemplate, effectiveVarColumns]);

  const filteredContacts = useMemo(() => {
    const q = contactFilter.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) => c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q),
    );
  }, [contacts, contactFilter]);

  const resolvedRecipients = useMemo<ResolvedRecipient[]>(() => {
    const byPhone = new Map<string, ResolvedRecipient>();
    const contactByPhone = new Map(contacts.map((c) => [c.phone, c]));

    for (const item of effectiveImported) {
      byPhone.set(item.phone, {
        phone: item.phone,
        name: item.name || contactByPhone.get(item.phone)?.name,
        vars: item.vars,
      });
    }

    for (const phone of selectedContactPhones) {
      if (!byPhone.has(phone)) {
        const contact = contactByPhone.get(phone);
        byPhone.set(phone, { phone, name: contact?.name });
      }
    }

    const trimmedManual = manualPhone.trim();
    if (trimmedManual) {
      for (const part of trimmedManual.split(/[,;\n]+/)) {
        const normalized = normalizePhoneClient(part);
        if (normalized && !byPhone.has(normalized)) {
          const contact = contactByPhone.get(normalized);
          byPhone.set(normalized, { phone: normalized, name: contact?.name });
        }
      }
    }

    return Array.from(byPhone.values());
  }, [effectiveImported, selectedContactPhones, manualPhone, contacts]);

  const allRecipients = useMemo(
    () => resolvedRecipients.map((r) => r.phone),
    [resolvedRecipients],
  );

  const invalidRecipients = useMemo(
    () => allRecipients.filter((p) => !isValidE164(p)),
    [allRecipients],
  );

  const sampleRecipient = resolvedRecipients[0];

  const previewBodyText = useMemo(() => {
    if (mode === 'text') return textBody;
    if (!activeTemplate) return '';
    let rendered = activeTemplate.bodyText || `[Template: ${activeTemplate.name}]`;
    for (let i = 0; i < activeTemplate.variableCount; i++) {
      const placeholder = `{{${i + 1}}}`;
      const val = resolveParamForRecipient(variableMappings[i], sampleRecipient);
      rendered = rendered.split(placeholder).join(val || placeholder);
    }
    return rendered;
  }, [mode, textBody, activeTemplate, variableMappings, sampleRecipient]);

  const resultsSummary = useMemo(() => {
    if (!lastResults) return null;
    const sent = lastResults.filter((r) => r.status === 'accepted').length;
    const failed = lastResults.filter((r) => r.status === 'failed').length;
    return { sent, failed };
  }, [lastResults]);

  const toggleContact = (phone: string) => {
    setSelectedContactPhones((prev) =>
      prev.includes(phone) ? prev.filter((p) => p !== phone) : [...prev, phone],
    );
  };

  const handleTemplateSelect = (key: string) => {
    setSelectedTemplateKey(key);
    const [name, language] = key.split('::');
    const tpl = templates.find((t) => t.name === name && t.language === language);
    setVariableMappings(buildDefaultMappings(tpl?.variableCount || 0, effectiveVarColumns));
  };

  const handleImportLoaded = (
    recipients: ImportedRecipient[],
    varColumns: string[],
    fileName: string,
  ) => {
    if (onLoadImported) {
      onLoadImported(recipients, varColumns, fileName);
    } else {
      setLocalImported({ recipients, varColumns, fileName });
    }
  };

  const handleClearImportedBatch = () => {
    if (onClearImported) {
      onClearImported();
    }
    setLocalImported({ recipients: [], varColumns: [], fileName: '' });
  };

  const handleDownloadFailedCsv = () => {
    if (!lastResults) return;
    const failed = lastResults.filter((r) => r.status === 'failed');
    if (failed.length === 0) return;
    downloadCsv(
      'failed-recipients.csv',
      ['phone', 'name', 'error_code', 'error_message'],
      failed.map((item) => [
        item.recipientPhone,
        item.recipientName || '',
        item.errorCode ?? '',
        item.errorMessage || '',
      ]),
    );
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setLastResults(null);

    if (!accountId) {
      setFormError('Connect and select a WhatsApp Business account before sending.');
      return;
    }
    if (resolvedRecipients.length === 0) {
      setFormError(
        'Enter a recipient phone number, select a contact, or import a CSV/Excel file.',
      );
      return;
    }
    if (invalidRecipients.length > 0) {
      setFormError(
        `Invalid phone number format: ${invalidRecipients.join(', ')}. Use E.164 format (e.g. +923001234567).`,
      );
      return;
    }
    if (mode === 'text' && !textBody.trim()) {
      setFormError('Write a message before sending.');
      return;
    }
    if (mode === 'template') {
      if (!activeTemplate) {
        setFormError('Select an approved WhatsApp template from your Meta account.');
        return;
      }
      if (String(activeTemplate.status || '').toUpperCase() !== 'APPROVED') {
        setFormError(
          `Template "${activeTemplate.name}" is not APPROVED by Meta yet. Only APPROVED templates can be sent.`,
        );
        return;
      }
      if (activeTemplateDisabled) {
        setFormError('Meta only allows hello_world on Public Test Numbers.');
        return;
      }
    }

    setSending(true);
    try {
      const recipientPayloads =
        mode === 'template' && activeTemplate
          ? resolvedRecipients.map((recipient) => ({
              phone: recipient.phone,
              name: recipient.name,
              templateParams: Array.from({ length: activeTemplate.variableCount }, (_, i) =>
                resolveParamForRecipient(variableMappings[i], recipient),
              ),
            }))
          : resolvedRecipients.map((recipient) => ({
              phone: recipient.phone,
              name: recipient.name,
            }));

      const fallbackParams =
        mode === 'template' && activeTemplate
          ? Array.from({ length: activeTemplate.variableCount }, (_, i) =>
              resolveParamForRecipient(variableMappings[i], sampleRecipient),
            )
          : undefined;

      const res = await api.sendMessages({
        accountId,
        recipients: allRecipients,
        recipientPayloads,
        mode,
        text: mode === 'text' ? textBody.trim() : undefined,
        templateName: mode === 'template' ? activeTemplate?.name : undefined,
        templateLanguage: mode === 'template' ? activeTemplate?.language : undefined,
        templateParams: fallbackParams,
      });
      setLastResults(res.results);
      onAfterSend();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const selectedAccount = accounts.find((a) => a.id === accountId);
  const hasAnyMappingSource =
    effectiveVarColumns.length > 0 || resolvedRecipients.some((r) => Boolean(r.name));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111816]">Message Sender</h1>
          <p className="text-sm text-[#4e5d56] mt-1">
            Send individual or bulk messages through the official Meta WhatsApp Cloud API.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <Upload className="w-4 h-4 text-[#16a34a]" />
            Import CSV / Excel
          </button>
          {connectedAccounts.length === 0 && (
            <button
              type="button"
              onClick={() => onNavigate('accounts')}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] cursor-pointer whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <Smartphone className="w-4 h-4" />
              Connect WhatsApp
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        {/* Composer Form */}
        <form
          onSubmit={handleSend}
          className="xl:col-span-2 bg-white border border-[#e2e8e4] rounded-xl p-6 space-y-5"
        >
          {formError && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{formError}</span>
            </div>
          )}

          {/* Account Selector */}
          <div>
            <label
              htmlFor="sender-account"
              className="block text-sm font-medium text-[#111816] mb-1.5"
            >
              WhatsApp Business Account
            </label>
            {connectedAccounts.length === 0 ? (
              <div className="px-4 py-3 rounded-lg bg-[#f8faf9] border border-[#e2e8e4] text-sm text-[#4e5d56]">
                No connected WhatsApp Business number yet. Connect an eligible number in{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('accounts')}
                  className="text-[#16a34a] font-medium hover:underline cursor-pointer"
                >
                  WhatsApp Accounts
                </button>{' '}
                to send messages.
              </div>
            ) : (
              <select
                id="sender-account"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-[#e2e8e4] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#16a34a]/30 focus:border-[#16a34a]"
              >
                {connectedAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.displayPhoneNumber} — {acc.wabaName}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Recipient Input + Imported Batch Chip + Contact Multi-Select */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="manual-recipient"
                className="block text-sm font-medium text-[#111816]"
              >
                Recipient phone number(s)
              </label>
              <span className="text-xs font-mono text-[#607068] tabular-nums">
                {allRecipients.length} selected
              </span>
            </div>

            {effectiveImported.length > 0 && (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[#eefaf2] border border-[#b7e4c7] text-xs text-[#0b5d44]">
                <div className="flex items-center gap-2 min-w-0">
                  <FileSpreadsheet className="w-4 h-4 text-[#16a34a] shrink-0" />
                  <span className="truncate">
                    Loaded <strong className="font-semibold">{effectiveImported.length}</strong>{' '}
                    number{effectiveImported.length === 1 ? '' : 's'}
                    {effectiveFileName ? ` from ${effectiveFileName}` : ''}
                    {effectiveVarColumns.length > 0
                      ? ` · columns: ${effectiveVarColumns.join(', ')}`
                      : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleClearImportedBatch}
                  className="inline-flex items-center gap-1 font-medium text-[#0b5d44] hover:text-red-700 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                  Clear
                </button>
              </div>
            )}

            <input
              id="manual-recipient"
              type="text"
              value={manualPhone}
              onChange={(e) => setManualPhone(e.target.value)}
              placeholder="+923001234567 (separate multiple with commas)"
              className="w-full px-3.5 py-2 text-sm font-mono border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/30 focus:border-[#16a34a]"
            />

            {contacts.length > 0 && (
              <div className="border border-[#e2e8e4] rounded-lg overflow-hidden">
                <div className="px-3 py-2 bg-[#f8faf9] border-b border-[#e2e8e4] flex items-center justify-between gap-2">
                  <input
                    type="text"
                    value={contactFilter}
                    onChange={(e) => setContactFilter(e.target.value)}
                    placeholder="Filter saved contacts"
                    className="flex-1 bg-transparent text-xs text-[#111816] focus:outline-none"
                  />
                  {selectedContactPhones.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedContactPhones([])}
                      className="text-xs font-medium text-[#4e5d56] hover:text-[#111816] cursor-pointer whitespace-nowrap"
                    >
                      Clear selection
                    </button>
                  )}
                </div>
                <div className="max-h-40 overflow-y-auto crm-scroll divide-y divide-[#e2e8e4]">
                  {filteredContacts.map((c) => {
                    const checked = selectedContactPhones.includes(c.phone);
                    return (
                      <label
                        key={c.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-[#f8faf9] cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleContact(c.phone)}
                            className="w-4 h-4 accent-[#16a34a] rounded cursor-pointer shrink-0"
                          />
                          <span className="font-medium text-[#111816] truncate">{c.name}</span>
                        </span>
                        <span className="text-xs font-mono text-[#607068] tabular-nums shrink-0">
                          {c.phone}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Mode Selector */}
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1 p-1 bg-[#f2f6f3] rounded-lg">
              <button
                type="button"
                onClick={() => setMode('text')}
                className={`px-3.5 py-2 text-sm font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'text'
                    ? 'bg-white text-[#111816] shadow-xs'
                    : 'text-[#4e5d56] hover:text-[#111816]'
                }`}
              >
                Text Message (24h Window)
              </button>
              <button
                type="button"
                onClick={() => setMode('template')}
                className={`px-3.5 py-2 text-sm font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'template'
                    ? 'bg-white text-[#111816] shadow-xs'
                    : 'text-[#4e5d56] hover:text-[#111816]'
                }`}
              >
                Approved Template
              </button>
            </div>
            <p className="text-xs text-[#607068]">
              {mode === 'text'
                ? "Meta permits free-form text messages only within 24 hours of a recipient's last inbound message."
                : 'Use an APPROVED WhatsApp template synced from Meta to send bulk or cold outreach outside the 24-hour window.'}
            </p>
          </div>

          {mode === 'text' ? (
            <div>
              <label
                htmlFor="sender-text"
                className="block text-sm font-medium text-[#111816] mb-1.5"
              >
                Message text
              </label>
              <textarea
                id="sender-text"
                rows={4}
                maxLength={4096}
                value={textBody}
                onChange={(e) => setTextBody(e.target.value)}
                placeholder="Write your WhatsApp message…"
                className="w-full px-3.5 py-2.5 text-sm border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/30 focus:border-[#16a34a] resize-y"
              />
              <div className="text-xs text-[#6c7c74] text-right mt-1 font-mono tabular-nums">
                {textBody.length} / 4096
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="template-select"
                  className="block text-sm font-medium text-[#111816]"
                >
                  Approved template
                </label>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigate('templates')}
                    className="text-xs font-medium text-[#4e5d56] hover:text-[#111816] cursor-pointer"
                  >
                    Manage templates
                  </button>
                  {accountId && (
                    <button
                      type="button"
                      onClick={() => loadTemplates(accountId)}
                      disabled={templatesLoading}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#16a34a] hover:text-[#15803d] cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${templatesLoading ? 'animate-spin' : ''}`}
                      />
                      Refresh from Meta
                    </button>
                  )}
                </div>
              </div>

              {templatesError && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  {templatesError}
                </div>
              )}

              {templates.length > 0 ? (
                <div className="space-y-2">
                  <select
                    id="template-select"
                    value={selectedTemplateKey}
                    onChange={(e) => handleTemplateSelect(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-[#e2e8e4] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#16a34a]/30 focus:border-[#16a34a]"
                  >
                    {!selectedTemplateKey && (
                      <option value="">Select an approved template…</option>
                    )}
                    {templates.map((t) => {
                      const disabled = t.name === 'hello_world' && !isTestNumber;
                      return (
                        <option
                          key={`${t.name}::${t.language}`}
                          value={`${t.name}::${t.language}`}
                          disabled={disabled}
                        >
                          {t.name} ({t.language}) — {t.category}
                          {disabled ? ' [Public Test Numbers only]' : ''}
                        </option>
                      );
                    })}
                  </select>
                  {!isTestNumber && templates.some((t) => t.name === 'hello_world') && (
                    <div className="flex items-center gap-1.5 text-[11px] text-[#607068]">
                      <Info className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        hello_world is disabled because Meta only allows hello_world on Public Test
                        Numbers.
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                !templatesLoading &&
                !templatesError && (
                  <div className="p-3.5 rounded-lg bg-[#f8faf9] border border-[#e2e8e4] text-xs text-[#4e5d56]">
                    No approved templates found for this WhatsApp Business Account. Create one in the{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('templates')}
                      className="text-[#16a34a] font-medium hover:underline cursor-pointer"
                    >
                      Templates
                    </button>{' '}
                    page and wait for Meta review.
                  </div>
                )
              )}

              {activeTemplate && activeTemplate.variableCount > 0 && (
                <div className="space-y-3 p-4 rounded-xl bg-[#f8faf9] border border-[#e2e8e4]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-[#111816]">
                      Template variable mapping
                    </div>
                    <span className="text-[11px] text-[#607068]">
                      Personalized per recipient
                    </span>
                  </div>

                  {Array.from({ length: activeTemplate.variableCount }).map((_, i) => {
                    const mapping = variableMappings[i] || { source: 'static', staticValue: '' };
                    return (
                      <div key={i} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                        <span className="sm:col-span-2 text-xs font-mono font-medium text-[#0b5d44]">
                          {`{{${i + 1}}}`}
                        </span>
                        {hasAnyMappingSource && (
                          <select
                            value={mapping.source}
                            onChange={(e) =>
                              setVariableMappings((prev) => ({
                                ...prev,
                                [i]: { ...mapping, source: e.target.value },
                              }))
                            }
                            aria-label={`Source for variable ${i + 1}`}
                            className="sm:col-span-4 px-2.5 py-2 text-xs bg-white border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/30 focus:border-[#16a34a]"
                          >
                            <option value="static">Static value</option>
                            <option value="name">Contact name</option>
                            {effectiveVarColumns.map((col) => (
                              <option key={col} value={col}>
                                Column: {col}
                              </option>
                            ))}
                          </select>
                        )}
                        <input
                          type="text"
                          value={mapping.staticValue}
                          onChange={(e) =>
                            setVariableMappings((prev) => ({
                              ...prev,
                              [i]: { ...mapping, staticValue: e.target.value },
                            }))
                          }
                          placeholder={
                            mapping.source === 'static'
                              ? `Value for {{${i + 1}}}`
                              : `Fallback if ${mapping.source} is empty`
                          }
                          className={`${
                            hasAnyMappingSource ? 'sm:col-span-6' : 'sm:col-span-10'
                          } w-full px-3 py-2 text-xs bg-white border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/30 focus:border-[#16a34a]`}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end">
            <button
              type="submit"
              disabled={
                sending ||
                connectedAccounts.length === 0 ||
                allRecipients.length === 0 ||
                (mode === 'template' && (!activeTemplate || activeTemplateDisabled))
              }
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] transition-colors cursor-pointer disabled:bg-[#9cb5a5] disabled:cursor-not-allowed whitespace-nowrap min-h-[42px]"
            >
              <Send className="w-4 h-4" />
              {sending
                ? 'Sending via Meta API…'
                : `Send to ${allRecipients.length || 0} recipient${
                    allRecipients.length === 1 ? '' : 's'
                  }`}
            </button>
          </div>
        </form>

        {/* Live Preview + Actual API Results */}
        <div className="space-y-6">
          <section className="bg-white border border-[#e2e8e4] rounded-xl p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-[#111816]">WhatsApp Preview</h2>
              {sampleRecipient && mode === 'template' && (
                <span className="text-[11px] font-mono text-[#607068] truncate max-w-[140px]">
                  {sampleRecipient.name || sampleRecipient.phone}
                </span>
              )}
            </div>
            <div className="rounded-lg bg-[#efeae2] p-4 min-h-[160px] flex flex-col justify-end">
              {previewBodyText ? (
                <div className="self-end max-w-[92%] rounded-lg rounded-tr-xs bg-[#e6f6ec] border border-[#cde8d6] px-3.5 py-2.5 text-sm text-[#111816] shadow-xs space-y-1">
                  {mode === 'template' && activeTemplate?.headerText && (
                    <div className="font-semibold text-[#111816] break-words">
                      {activeTemplate.headerText}
                    </div>
                  )}
                  <div className="whitespace-pre-wrap break-words leading-relaxed">
                    {previewBodyText}
                  </div>
                  {mode === 'template' && activeTemplate?.footerText && (
                    <div className="text-[11px] text-[#607068] break-words">
                      {activeTemplate.footerText}
                    </div>
                  )}
                  <div className="text-[11px] text-[#607068] text-right pt-0.5 font-mono">
                    {selectedAccount?.displayPhoneNumber || 'Preview'}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#607068] text-center my-auto">
                  Message content preview will appear here.
                </p>
              )}
            </div>
          </section>

          {lastResults && resultsSummary && (
            <section className="bg-white border border-[#e2e8e4] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#111816]">Actual Sending Results</h2>
                {resultsSummary.failed > 0 && (
                  <button
                    type="button"
                    onClick={handleDownloadFailedCsv}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Failed CSV
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="px-3 py-2 rounded-lg bg-[#eefaf2] border border-[#b7e4c7]">
                  <div className="text-[11px] text-[#0b5d44]">Sent</div>
                  <div className="text-lg font-semibold font-mono text-[#16a34a] tabular-nums">
                    {resultsSummary.sent}
                  </div>
                </div>
                <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200">
                  <div className="text-[11px] text-red-700">Failed</div>
                  <div className="text-lg font-semibold font-mono text-red-700 tabular-nums">
                    {resultsSummary.failed}
                  </div>
                </div>
              </div>

              <ul className="divide-y divide-[#e2e8e4] text-xs max-h-72 overflow-y-auto crm-scroll">
                {lastResults.map((res, idx) => (
                  <li key={`${res.recipientPhone}_${idx}`} className="py-2.5 flex items-start gap-2.5">
                    {res.status === 'accepted' ? (
                      <CheckCircle2 className="w-4 h-4 text-[#16a34a] shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="font-mono text-[#111816] font-medium">
                        {res.recipientPhone}
                        {res.recipientName ? (
                          <span className="font-sans text-[#607068] font-normal">
                            {' '}
                            · {res.recipientName}
                          </span>
                        ) : null}
                      </div>
                      {res.status === 'accepted' ? (
                        <div className="text-[#0b5d44] mt-0.5 break-all">
                          Accepted by Meta · ID {res.metaMessageId}
                        </div>
                      ) : (
                        <div className="text-red-700 mt-0.5 break-words">
                          {res.errorCode ? `[Code ${res.errorCode}] ` : ''}
                          {res.errorMessage}
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>

      {/* Sending History */}
      <section className="bg-white border border-[#e2e8e4] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#e2e8e4]">
          <h2 className="text-base font-semibold text-[#111816]">Sending History</h2>
        </div>

        {history.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-[#4e5d56]">
            No send attempts recorded yet. Only actual Meta Cloud API requests and results appear
            here.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#e2e8e4] bg-[#f8faf9] text-xs font-medium text-[#4e5d56]">
                  <th className="py-3 px-6 whitespace-nowrap">Recipient</th>
                  <th className="py-3 px-4 whitespace-nowrap">Type</th>
                  <th className="py-3 px-4">Message</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-6 text-right whitespace-nowrap">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e2e8e4] text-sm">
                {history.map((item) => (
                  <tr key={item.id} className="hover:bg-[#f8faf9]">
                    <td className="py-3 px-6 whitespace-nowrap">
                      <div className="font-mono text-xs font-medium text-[#111816] tabular-nums">
                        {item.recipientPhone}
                      </div>
                      {item.recipientName && (
                        <div className="text-xs text-[#607068]">{item.recipientName}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#4e5d56] capitalize whitespace-nowrap">
                      {item.mode}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#4e5d56] max-w-md">
                      <div className="truncate">{item.bodyPreview}</div>
                      {item.errorMessage && (
                        <div className="text-red-700 mt-0.5 break-words">{item.errorMessage}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`text-xs font-medium ${
                          item.status === 'failed'
                            ? 'text-red-700'
                            : item.status === 'read' || item.status === 'delivered'
                              ? 'text-[#16a34a]'
                              : 'text-[#111816]'
                        }`}
                      >
                        {statusLabel(item.status)}
                      </span>
                    </td>
                    <td className="py-3 px-6 text-right text-xs font-mono text-[#607068] tabular-nums whitespace-nowrap">
                      {formatDateTime(item.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ImportNumbersModal
        open={importModalOpen}
        mode="sender"
        onClose={() => setImportModalOpen(false)}
        onContactsSaved={() => onAfterSend()}
        onLoadToSender={handleImportLoaded}
      />
    </div>
  );
}
