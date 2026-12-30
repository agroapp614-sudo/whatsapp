import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCheck,
  Clock,
  Copy,
  ExternalLink,
  Heart,
  Info,
  Loader2,
  Pencil,
  Phone,
  Reply,
  Send,
  X,
} from 'lucide-react';
import {
  DEFAULT_SAMPLE_DATA,
  STUDIO_API_STATUS_LABELS,
  STUDIO_CATEGORIES,
  STUDIO_LANGUAGES,
  STUDIO_VARIABLES,
  extractStudioVariables,
  getLanguageDir,
  interpolateStudioVariables,
} from '../../data/studioTemplatesMeta';
import type { StudioLanguage, StudioTemplate } from '../../types/studioTemplate';
import { TemplateVisualPreview } from './TemplateVisualPreview';

interface StudioPreviewModalProps {
  open: boolean;
  template: StudioTemplate | null;
  metaStatus?: string;
  submitting?: boolean;
  onClose: () => void;
  onCustomize: (template: StudioTemplate, selectedLang: StudioLanguage) => void;
  onDuplicate: (template: StudioTemplate) => void;
  onToggleFavorite: (id: string) => void;
  onSubmitForApproval?: (template: StudioTemplate, selectedLang: StudioLanguage) => void;
  onUseTemplate: (template: StudioTemplate, renderedText: string) => void;
}

export function StudioPreviewModal({
  open,
  template,
  metaStatus,
  submitting = false,
  onClose,
  onCustomize,
  onDuplicate,
  onToggleFavorite,
  onSubmitForApproval,
  onUseTemplate,
}: StudioPreviewModalProps) {
  const [selectedLang, setSelectedLang] = useState<StudioLanguage>('en');
  const [sampleValues, setSampleValues] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open || !template) return;
    setSelectedLang(template.language || template.defaultLanguage || 'en');
    setSampleValues({ ...DEFAULT_SAMPLE_DATA, ...(template.sampleData || {}) });
  }, [open, template]);

  const activeVariant = useMemo(() => {
    if (!template) return null;
    return template.variants[selectedLang] || template.variants.en || Object.values(template.variants)[0] || null;
  }, [template, selectedLang]);

  const varsInMessage = useMemo(() => {
    if (!activeVariant) return [];
    return extractStudioVariables(
      `${activeVariant.headerText || ''} ${activeVariant.body || ''} ${activeVariant.footer || ''}`,
    );
  }, [activeVariant]);

  const dir = getLanguageDir(selectedLang);

  const renderedHeader = useMemo(
    () => interpolateStudioVariables(activeVariant?.headerText || '', sampleValues),
    [activeVariant, sampleValues],
  );
  const renderedBody = useMemo(
    () => interpolateStudioVariables(activeVariant?.body || '', sampleValues),
    [activeVariant, sampleValues],
  );
  const renderedFooter = useMemo(
    () => interpolateStudioVariables(activeVariant?.footer || '', sampleValues),
    [activeVariant, sampleValues],
  );

  const categoryLabel = useMemo(() => {
    if (!template) return '';
    return STUDIO_CATEGORIES.find((c) => c.id === template.category)?.label || template.category;
  }, [template]);

  if (!open || !template || !activeVariant) return null;

  const apiInfo = STUDIO_API_STATUS_LABELS[template.apiStatus];
  const activeButtons = activeVariant.buttons || template.buttons || [];
  const fullSenderText = [renderedHeader, renderedBody].filter(Boolean).join('\n\n');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[1px] p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="studio-preview-title"
    >
      <div className="w-full max-w-5xl bg-white border border-[#e2e8e4] rounded-2xl shadow-2xl overflow-hidden max-h-[94vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#e2e8e4] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="text-xs text-[#607068] flex items-center gap-1.5 flex-wrap">
              {typeof template.number === 'number' && (
                <span className="font-mono">{String(template.number).padStart(2, '0')}</span>
              )}
              {typeof template.number === 'number' && <span aria-hidden="true">·</span>}
              <span>{categoryLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{template.subcategory}</span>
            </div>
            <h2
              id="studio-preview-title"
              className="text-lg font-semibold text-[#111816] truncate mt-0.5"
            >
              {template.name}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="p-2 rounded-lg text-[#607068] hover:text-[#111816] hover:bg-[#f4f7f5] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body Split */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 min-h-0">
          {/* Left: Details + Language + Editable Sample Variables */}
          <div className="lg:col-span-6 p-6 space-y-5 lg:border-r lg:border-[#e2e8e4]">
            <p className="text-sm text-[#4e5d56] leading-relaxed">{template.description}</p>

            {/* Unboxed Metadata Grid */}
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 py-4 border-y border-[#e2e8e4] text-xs">
              <div>
                <div className="text-[#6c7c74]">Media Format</div>
                <div className="font-medium text-[#111816] mt-0.5">{template.mediaFormat}</div>
              </div>
              <div>
                <div className="text-[#6c7c74]">API Classification</div>
                <div className="font-medium text-[#111816] mt-0.5">
                  {template.apiClassification}
                </div>
              </div>
              <div>
                <div className="text-[#6c7c74]">Meta API Status</div>
                <div className={`font-medium mt-0.5 ${apiInfo.className}`}>{apiInfo.label}</div>
              </div>
              <div>
                <div className="text-[#6c7c74]">Usage Count</div>
                <div className="font-mono font-medium text-[#111816] tabular-nums mt-0.5">
                  {template.usageCount}
                </div>
              </div>
            </div>

            {/* Language Variants */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#111816]">Language Variant</div>
              <div className="flex items-center gap-1 p-1 bg-[#f2f6f3] rounded-lg flex-wrap">
                {STUDIO_LANGUAGES.map((lang) => {
                  const hasVariant = Boolean(template.variants[lang.id]);
                  if (!hasVariant && lang.id !== selectedLang) return null;
                  const active = selectedLang === lang.id;
                  return (
                    <button
                      key={lang.id}
                      type="button"
                      onClick={() => setSelectedLang(lang.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white text-[#111816] shadow-xs'
                          : 'text-[#4e5d56] hover:text-[#111816]'
                      }`}
                    >
                      {lang.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Editable Sample Values */}
            {varsInMessage.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#111816]">
                    Preview Sample Variables
                  </div>
                  <span className="text-[11px] text-[#607068]">Updates preview live</span>
                </div>
                <div className="space-y-2 max-h-56 overflow-y-auto crm-scroll pr-1">
                  {varsInMessage.map((varKey) => {
                    const meta = STUDIO_VARIABLES.find((v) => v.key === varKey);
                    return (
                      <div key={varKey} className="grid grid-cols-12 gap-2 items-center">
                        <label
                          htmlFor={`preview-var-${varKey}`}
                          className="col-span-5 text-[11px] font-mono text-[#0b5d44] truncate"
                          title={meta ? `Maps to ${meta.crmField}` : varKey}
                        >
                          {`{{${varKey}}}`}
                        </label>
                        <input
                          id={`preview-var-${varKey}`}
                          type="text"
                          value={sampleValues[varKey] || ''}
                          onChange={(e) =>
                            setSampleValues((prev) => ({ ...prev, [varKey]: e.target.value }))
                          }
                          placeholder={meta?.sample || varKey}
                          className="col-span-7 px-2.5 py-1.5 text-xs bg-[#f8faf9] border border-[#e2e8e4] rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-start gap-2 text-xs text-[#607068] pt-1">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#4e5d56]" />
              <span>
                This is a sample CRM visual preview — not a sent message or automatically approved
                Meta WhatsApp API template.
              </span>
            </div>
          </div>

          {/* Right: Realistic WhatsApp Chat Preview */}
          <div className="lg:col-span-6 p-6 bg-[#f8faf9] flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#111816]">WhatsApp Preview</span>
              <span className="text-[#607068]">Sample preview · Not sent</span>
            </div>

            <div className="rounded-2xl overflow-hidden border border-[#dfd8cc] bg-[#efeae2] flex-1 flex flex-col">
              {/* Mock Chat Header */}
              <div className="px-4 py-2.5 bg-[#0b5d44] text-white flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">
                    {sampleValues.business_name || 'Your Business'}
                  </div>
                  <div className="text-[10.5px] text-white/75 truncate">
                    Preview for {sampleValues.customer_name || 'Customer'}
                  </div>
                </div>
                <span className="text-[10px] font-mono text-white/80 shrink-0">SAMPLE</span>
              </div>

              {/* Chat Canvas */}
              <div className="p-4 sm:p-5 flex-1 flex flex-col justify-center">
                <div
                  dir={dir}
                  className="bg-white rounded-xl rounded-tl-xs shadow-sm border border-black/5 overflow-hidden max-w-[96%] w-full mx-auto"
                >
                  {template.mediaFormat !== 'Text Only' && (
                    <div className="border-b border-[#eef2f0]">
                      <TemplateVisualPreview
                        template={template}
                        sampleData={sampleValues}
                        compact={false}
                      />
                    </div>
                  )}

                  <div className="px-4 py-3 space-y-2">
                    {renderedHeader && (
                      <div className="text-[14px] font-semibold text-[#111816] leading-snug">
                        {renderedHeader}
                      </div>
                    )}
                    <div className="text-[13.5px] text-[#111b21] whitespace-pre-wrap break-words leading-relaxed">
                      {renderedBody}
                    </div>
                    {renderedFooter && (
                      <div className="text-[11px] text-[#667781] pt-0.5">{renderedFooter}</div>
                    )}
                    <div className="flex items-center justify-end gap-1 text-[10.5px] text-[#667781]">
                      <span className="font-mono">10:24</span>
                      <CheckCheck className="w-3.5 h-3.5 text-[#53bdeb]" />
                    </div>
                  </div>

                  {activeButtons.length > 0 && (
                    <div className="border-t border-[#e9edef] divide-y divide-[#e9edef]">
                      {activeButtons.slice(0, 3).map((btn) => (
                        <div
                          key={btn.id}
                          className="py-2.5 px-3 text-center text-[13px] font-medium text-[#027eb5] flex items-center justify-center gap-1.5"
                        >
                          {btn.type === 'url' ? (
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          ) : btn.type === 'phone' ? (
                            <Phone className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Reply className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span className="truncate">{btn.label}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-[#e2e8e4] bg-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => onToggleFavorite(template.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-lg border cursor-pointer transition-colors min-h-[40px] ${
                template.isFavorite
                  ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                  : 'bg-white text-[#111816] border-[#e2e8e4] hover:bg-[#f4f7f5]'
              }`}
            >
              <Heart className={`w-4 h-4 ${template.isFavorite ? 'fill-rose-500' : ''}`} />
              {template.isFavorite ? 'Favorited' : 'Add to Favorites'}
            </button>
            <button
              type="button"
              onClick={() => onDuplicate(template)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] cursor-pointer min-h-[40px]"
            >
              <Copy className="w-4 h-4 text-[#4e5d56]" />
              Duplicate
            </button>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => onCustomize(template, selectedLang)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] cursor-pointer min-h-[40px]"
            >
              <Pencil className="w-4 h-4 text-[#4e5d56]" />
              Customize
            </button>
            {metaStatus?.toUpperCase() === 'APPROVED' ? (
              <button
                type="button"
                onClick={() => onUseTemplate(template, fullSenderText)}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] cursor-pointer min-h-[40px]"
              >
                <Send className="w-4 h-4" />
                Use Template
              </button>
            ) : metaStatus?.toUpperCase() === 'PENDING' ||
              metaStatus?.toUpperCase() === 'IN_APPEAL' ? (
              <button
                type="button"
                disabled
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg cursor-not-allowed min-h-[40px]"
              >
                <Clock className="w-4 h-4" />
                Waiting for Meta Approval
              </button>
            ) : onSubmitForApproval ? (
              <button
                type="button"
                disabled={submitting}
                onClick={() => onSubmitForApproval(template, selectedLang)}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] cursor-pointer disabled:opacity-60 min-h-[40px]"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Submitting…
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    {metaStatus?.toUpperCase() === 'REJECTED'
                      ? 'Edit & Resubmit'
                      : 'Submit for Approval'}
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onUseTemplate(template, fullSenderText)}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] cursor-pointer min-h-[40px]"
              >
                <Send className="w-4 h-4" />
                Use Template
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
