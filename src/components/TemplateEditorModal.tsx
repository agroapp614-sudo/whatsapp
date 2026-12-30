import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCheck,
  CheckCircle2,
  Loader2,
  Save,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type { MetaTemplate } from '../types';
import { api } from '../lib/api';
import {
  detectTemplateVarNumbers,
  sanitizeTemplateName,
  validateMetaTemplateInput,
} from '../lib/templateValidation';

export interface TemplateEditorInitialData {
  source: 'blank' | 'preset' | 'draft' | 'meta';
  presetTitle?: string;
  draftId?: string;
  originalStatus?: string;
  name: string;
  category: 'UTILITY' | 'MARKETING' | 'AUTHENTICATION';
  language: string;
  headerText?: string;
  bodyText: string;
  footerText?: string;
  sampleVars?: string[];
}

interface TemplateEditorModalProps {
  open: boolean;
  initial: TemplateEditorInitialData | null;
  accountId: string;
  accountLabel?: string;
  onClose: () => void;
  onDraftSaved: (draft: MetaTemplate) => void;
  onSubmitted: (template: MetaTemplate) => void;
}

const LANGUAGE_OPTIONS = [
  { code: 'en_US', label: 'English (US) — en_US' },
  { code: 'en', label: 'English — en' },
  { code: 'en_GB', label: 'English (UK) — en_GB' },
  { code: 'ur', label: 'Urdu — ur' },
  { code: 'ar', label: 'Arabic — ar' },
  { code: 'hi', label: 'Hindi — hi' },
  { code: 'es', label: 'Spanish — es' },
  { code: 'fr', label: 'French — fr' },
  { code: 'de', label: 'German — de' },
];

function renderHighlightedBody(
  body: string,
  sampleMap: Record<number, string>,
): React.ReactNode {
  if (!body) {
    return (
      <span className="text-[#9aa8a1] italic">Your WhatsApp message preview updates live…</span>
    );
  }
  const parts = body.split(/(\{\{\d+\}\})/g);
  return parts.map((part, index) => {
    const match = part.match(/^\{\{(\d+)\}\}$/);
    if (!match) {
      return <React.Fragment key={index}>{part}</React.Fragment>;
    }
    const varNum = Number(match[1]);
    const sample = sampleMap[varNum]?.trim();
    return (
      <mark
        key={index}
        className={`px-1 py-0.5 rounded text-[13px] font-medium ${
          sample
            ? 'bg-[#dcfce7] text-[#0b5d44]'
            : 'bg-amber-100 text-amber-900 border border-amber-200/70'
        }`}
      >
        {sample || part}
      </mark>
    );
  });
}

export function TemplateEditorModal({
  open,
  initial,
  accountId,
  accountLabel,
  onClose,
  onDraftSaved,
  onSubmitted,
}: TemplateEditorModalProps) {
  const [nameInput, setNameInput] = useState('');
  const [categoryInput, setCategoryInput] = useState<'UTILITY' | 'MARKETING' | 'AUTHENTICATION'>(
    'MARKETING',
  );
  const [languageInput, setLanguageInput] = useState('en_US');
  const [headerInput, setHeaderInput] = useState('');
  const [bodyInput, setBodyInput] = useState('');
  const [footerInput, setFooterInput] = useState('');
  const [sampleValues, setSampleValues] = useState<Record<number, string>>({});
  const [savingDraft, setSavingDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!open || !initial) return;
    setActionError(null);
    setNameInput(initial.name || '');
    setCategoryInput(initial.category || 'MARKETING');
    setLanguageInput(initial.language || 'en_US');
    setHeaderInput(initial.headerText || '');
    setBodyInput(initial.bodyText || '');
    setFooterInput(initial.footerText || '');

    const vars = detectTemplateVarNumbers(initial.bodyText || '');
    const nextSamples: Record<number, string> = {};
    vars.forEach((varNum, pos) => {
      nextSamples[varNum] = initial.sampleVars?.[pos] || '';
    });
    setSampleValues(nextSamples);
  }, [open, initial]);

  const detectedVars = useMemo(() => detectTemplateVarNumbers(bodyInput), [bodyInput]);

  const validation = useMemo(
    () =>
      validateMetaTemplateInput({
        name: nameInput,
        headerText: headerInput,
        bodyText: bodyInput,
        footerText: footerInput,
        sampleVars: sampleValues,
      }),
    [nameInput, headerInput, bodyInput, footerInput, sampleValues],
  );

  const previewTime = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(undefined, {
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date());
    } catch {
      return '12:00';
    }
  }, [open]);

  if (!open || !initial) return null;

  const isBusy = savingDraft || submitting;
  const isEditingApproved =
    initial.source === 'meta' && (initial.originalStatus || '').toUpperCase() === 'APPROVED';

  const insertTokenAtCursor = (token: string) => {
    const textarea = bodyRef.current;
    if (!textarea) {
      setBodyInput((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${token}`);
      return;
    }
    const start = textarea.selectionStart ?? bodyInput.length;
    const end = textarea.selectionEnd ?? bodyInput.length;
    const before = bodyInput.slice(0, start);
    const after = bodyInput.slice(end);
    const needsLeadingSpace = before.length > 0 && !/[\s(]$/.test(before);
    const inserted = `${needsLeadingSpace ? ' ' : ''}${token}`;
    const next = `${before}${inserted}${after}`;
    setBodyInput(next);
    requestAnimationFrame(() => {
      textarea.focus();
      const caret = start + inserted.length;
      textarea.setSelectionRange(caret, caret);
    });
  };

  const handleInsertNextVar = () => {
    const nextNum = detectedVars.length > 0 ? Math.max(...detectedVars) + 1 : 1;
    insertTokenAtCursor(`{{${nextNum}}}`);
  };

  const handleSaveDraft = async () => {
    setActionError(null);
    const sanitizedName = sanitizeTemplateName(nameInput).replace(/^_+|_+$/g, '');
    if (!sanitizedName) {
      setActionError('Enter a template name before saving a draft.');
      return;
    }
    if (!bodyInput.trim()) {
      setActionError('Enter template body text before saving a draft.');
      return;
    }

    setSavingDraft(true);
    try {
      const sampleArr = detectedVars.map((n) => (sampleValues[n] || '').trim());
      const res = await api.saveTemplateDraft({
        id: initial.draftId,
        accountId: accountId || undefined,
        name: sanitizedName,
        category: categoryInput,
        language: languageInput,
        headerText: headerInput.trim() || undefined,
        bodyText: bodyInput,
        footerText: footerInput.trim() || undefined,
        sampleVars: sampleArr,
      });
      onDraftSaved(res.draft);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to save template draft.');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSendForApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);

    if (!accountId) {
      setActionError('Connect and select a WhatsApp Business account before submitting to Meta.');
      return;
    }

    if (!validation.valid) {
      setActionError(validation.errors[0]);
      return;
    }

    const sanitizedName = sanitizeTemplateName(nameInput).replace(/^_+|_+$/g, '');
    const sampleArr = detectedVars.map((n) => (sampleValues[n] || '').trim());

    setSubmitting(true);
    try {
      const res = await api.submitTemplate({
        accountId,
        draftId: initial.draftId,
        name: sanitizedName,
        category: categoryInput,
        language: languageInput,
        headerText: headerInput.trim() || undefined,
        bodyText: bodyInput.trim(),
        sampleVars: sampleArr,
        bodyExamples: sampleArr,
        footerText: footerInput.trim() || undefined,
      });
      onSubmitted(res.template);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Meta rejected the template submission.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[1px] p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="template-editor-title"
    >
      <div className="w-full max-w-5xl bg-white border border-[#e2e8e4] rounded-2xl shadow-2xl overflow-hidden max-h-[94vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#e2e8e4] flex items-center justify-between gap-4 shrink-0 bg-white">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 id="template-editor-title" className="text-lg font-semibold text-[#111816]">
                {initial.source === 'preset'
                  ? `Customize Preset: ${initial.presetTitle || initial.name}`
                  : initial.source === 'draft'
                    ? 'Edit Template Draft'
                    : initial.source === 'meta'
                      ? `Edit Template: ${initial.name}`
                      : 'Create Meta Message Template'}
              </h2>
              {initial.originalStatus && (
                <span className="px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-[#f2f6f3] border-[#e2e8e4] text-[#4e5d56]">
                  {initial.originalStatus.toUpperCase()}
                </span>
              )}
            </div>
            <p className="text-xs text-[#607068] mt-0.5 truncate">
              {accountLabel
                ? `Target WABA account: ${accountLabel}`
                : 'Save as draft now or select a connected WhatsApp account to submit for Meta approval.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Close template editor"
            className="p-2 rounded-lg text-[#607068] hover:text-[#111816] hover:bg-[#f4f7f5] cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Split-Screen Body */}
        <form
          id="template-editor-form"
          onSubmit={handleSendForApproval}
          className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 min-h-0"
        >
          {/* Left Pane: Edit Controls */}
          <div className="lg:col-span-7 p-6 space-y-4 lg:border-r lg:border-[#e2e8e4]">
            {isEditingApproved && (
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <div>
                  <strong>Heads up:</strong> Editing an already-approved template and sending it for
                  approval submits it back to Meta for re-review. Consider using a new name (e.g.{' '}
                  <span className="font-mono">{initial.name}_v2</span>) so your live approved copy
                  stays usable while Meta reviews the update.
                </div>
              </div>
            )}

            {actionError && (
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="break-words">{actionError}</span>
              </div>
            )}

            {/* Name */}
            <div>
              <label
                htmlFor="editor-tpl-name"
                className="block text-xs font-medium text-[#111816] mb-1"
              >
                Template Name <span className="text-red-600">*</span>
              </label>
              <input
                id="editor-tpl-name"
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(sanitizeTemplateName(e.target.value))}
                placeholder="flash_sale_promo"
                maxLength={512}
                required
                className="w-full px-3.5 py-2 text-sm font-mono border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
              />
              <p className="text-[11px] text-[#607068] mt-1">
                Auto-sanitized to Meta-safe lowercase letters, numbers, and underscores.
              </p>
            </div>

            {/* Category + Language */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="editor-tpl-category"
                  className="block text-xs font-medium text-[#111816] mb-1"
                >
                  Category
                </label>
                <select
                  id="editor-tpl-category"
                  value={categoryInput}
                  onChange={(e) =>
                    setCategoryInput(
                      e.target.value as 'UTILITY' | 'MARKETING' | 'AUTHENTICATION',
                    )
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
                >
                  <option value="MARKETING">MARKETING</option>
                  <option value="UTILITY">UTILITY</option>
                  <option value="AUTHENTICATION">AUTHENTICATION</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="editor-tpl-language"
                  className="block text-xs font-medium text-[#111816] mb-1"
                >
                  Language
                </label>
                <select
                  id="editor-tpl-language"
                  value={languageInput}
                  onChange={(e) => setLanguageInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
                >
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Header */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="editor-tpl-header" className="text-xs font-medium text-[#111816]">
                  Header Text <span className="text-[#6c7c74] font-normal">(Optional)</span>
                </label>
                <span className="text-[11px] font-mono text-[#6c7c74] tabular-nums">
                  {headerInput.length} / 60
                </span>
              </div>
              <input
                id="editor-tpl-header"
                type="text"
                maxLength={60}
                value={headerInput}
                onChange={(e) => setHeaderInput(e.target.value)}
                placeholder="Flash Sale Is Live"
                className="w-full px-3.5 py-2 text-sm border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
              />
            </div>

            {/* Body */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                <label htmlFor="editor-tpl-body" className="text-xs font-medium text-[#111816]">
                  Body Text <span className="text-red-600">*</span>
                </label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={handleInsertNextVar}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#0b5d44] bg-[#eefaf2] border border-[#b7e4c7] rounded-md hover:bg-[#dcfce7] cursor-pointer"
                  >
                    + {`{{${detectedVars.length > 0 ? Math.max(...detectedVars) + 1 : 1}}}`}
                  </button>
                  {detectedVars.slice(0, 4).map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => insertTokenAtCursor(`{{${num}}}`)}
                      className="px-1.5 py-1 text-[11px] font-mono text-[#4e5d56] bg-[#f4f7f5] border border-[#e2e8e4] rounded-md hover:bg-[#e8f6ed] hover:text-[#0b5d44] cursor-pointer"
                      title={`Insert {{${num}}} at cursor`}
                    >
                      {`{{${num}}}`}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                ref={bodyRef}
                id="editor-tpl-body"
                rows={5}
                maxLength={1024}
                value={bodyInput}
                onChange={(e) => setBodyInput(e.target.value)}
                placeholder="Hi {{1}}, we have a special offer for {{2}}. Reply YES for details."
                required
                className="w-full px-3.5 py-2.5 text-sm border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a] resize-y leading-relaxed"
              />
              <div className="text-[11px] text-[#6c7c74] text-right font-mono tabular-nums mt-0.5">
                {bodyInput.length} / 1024
              </div>
            </div>

            {/* Footer */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="editor-tpl-footer" className="text-xs font-medium text-[#111816]">
                  Footer Text <span className="text-[#6c7c74] font-normal">(Optional)</span>
                </label>
                <span className="text-[11px] font-mono text-[#6c7c74] tabular-nums">
                  {footerInput.length} / 60
                </span>
              </div>
              <input
                id="editor-tpl-footer"
                type="text"
                maxLength={60}
                value={footerInput}
                onChange={(e) => setFooterInput(e.target.value)}
                placeholder="Reply STOP to opt out"
                className="w-full px-3.5 py-2 text-sm border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
              />
            </div>

            {/* Sample Values for Meta Review */}
            {detectedVars.length > 0 && (
              <div className="p-4 rounded-xl bg-[#f8faf9] border border-[#e2e8e4] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#111816]">
                    Sample Values for Meta Review <span className="text-red-600">*</span>
                  </span>
                  <span className="text-[11px] text-[#607068]">
                    Shown highlighted in preview
                  </span>
                </div>
                <div className="space-y-2">
                  {detectedVars.map((varNum) => (
                    <div key={varNum} className="flex items-center gap-2.5">
                      <span className="text-xs font-mono font-semibold text-[#0b5d44] w-12 shrink-0">
                        {`{{${varNum}}}`}
                      </span>
                      <input
                        type="text"
                        value={sampleValues[varNum] || ''}
                        onChange={(e) =>
                          setSampleValues((prev) => ({ ...prev, [varNum]: e.target.value }))
                        }
                        placeholder={`Example value for {{${varNum}}}`}
                        className="flex-1 px-3 py-1.5 text-xs bg-white border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Pane: Live WhatsApp Preview + Meta Validation */}
          <div className="lg:col-span-5 p-6 bg-[#f8faf9] space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#111816] uppercase tracking-wider">
                Live WhatsApp Preview
              </div>
              <span className="text-[11px] font-mono text-[#607068]">
                {categoryInput} · {languageInput}
              </span>
            </div>

            {/* WhatsApp Chat Wallpaper Mock */}
            <div className="rounded-2xl bg-[#efeae2] border border-[#dfd8cc] p-4 sm:p-5 min-h-[260px] flex flex-col justify-between shadow-inner">
              <div className="flex items-center justify-center mb-3">
                <span className="px-2.5 py-0.5 rounded-md bg-white/80 text-[10px] font-medium text-[#54656f] shadow-xs">
                  TODAY
                </span>
              </div>

              <div className="bg-white rounded-xl rounded-tl-xs px-3.5 py-3 shadow-sm border border-black/5 max-w-[94%] space-y-1.5">
                {headerInput.trim() && (
                  <div className="text-[14px] font-semibold text-[#111816] leading-snug break-words">
                    {headerInput}
                  </div>
                )}
                <div className="text-[13.5px] text-[#111b21] whitespace-pre-wrap break-words leading-relaxed">
                  {renderHighlightedBody(bodyInput, sampleValues)}
                </div>
                {footerInput.trim() && (
                  <div className="text-[11.5px] text-[#667781] pt-0.5 break-words">
                    {footerInput}
                  </div>
                )}
                <div className="flex items-center justify-end gap-1 text-[10.5px] text-[#667781] pt-0.5">
                  <span>{previewTime}</span>
                  <CheckCheck className="w-3.5 h-3.5 text-[#53bdeb]" />
                </div>
              </div>
            </div>

            {/* Live Meta Formatting Rules Check */}
            <div
              className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                validation.errors.length > 0
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : validation.warnings.length > 0
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-[#eefaf2] border-[#b7e4c7] text-[#0b5d44]'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {validation.errors.length > 0 ? (
                  <>
                    <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                    Meta Rule Issues ({validation.errors.length})
                  </>
                ) : validation.warnings.length > 0 ? (
                  <>
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                    Meta Formatting Warnings ({validation.warnings.length})
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16a34a]" />
                    Passes Meta Formatting Checks
                  </>
                )}
              </div>

              {(validation.errors.length > 0 || validation.warnings.length > 0) && (
                <ul className="space-y-1 pl-6 list-disc">
                  {validation.errors.map((err, i) => (
                    <li key={`err_${i}`} className="text-red-800">
                      {err}
                    </li>
                  ))}
                  {validation.warnings.map((warn, i) => (
                    <li key={`warn_${i}`} className="text-amber-800">
                      {warn}
                    </li>
                  ))}
                </ul>
              )}

              {validation.errors.length === 0 && validation.warnings.length === 0 && (
                <p className="text-[#0b5d44]/90 pl-6">
                  Name, spacing, variable order, and review sample values look ready to submit to
                  Meta Graph API.
                </p>
              )}
            </div>

            {initial.source === 'preset' && (
              <div className="flex items-start gap-2 text-[11px] text-[#607068] px-1">
                <Sparkles className="w-3.5 h-3.5 text-[#16a34a] shrink-0 mt-0.5" />
                <span>
                  Tip: Customize the wording and sample values for your offer before clicking{' '}
                  <strong className="text-[#111816]">Submit for Approval</strong>.
                </span>
              </div>
            )}
          </div>
        </form>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-[#e2e8e4] bg-white flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="px-4 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] cursor-pointer min-h-[40px]"
          >
            Cancel
          </button>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={isBusy}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] cursor-pointer disabled:opacity-55 min-h-[40px]"
            >
              {savingDraft ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4 text-[#4e5d56]" />
              )}
              {savingDraft ? 'Saving…' : 'Save Draft'}
            </button>
            <button
              type="submit"
              form="template-editor-form"
              disabled={isBusy || !accountId}
              title={!accountId ? 'Connect and select a WhatsApp account first' : undefined}
              className="inline-flex items-center justify-center gap-2 px-5 py-2 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed min-h-[40px]"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              {submitting ? 'Submitting to Meta…' : 'Submit for Approval'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
