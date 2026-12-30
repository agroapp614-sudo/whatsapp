import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCheck,
  ExternalLink,
  Phone,
  Plus,
  Reply,
  Save,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_SAMPLE_DATA,
  STUDIO_CATEGORIES,
  STUDIO_DESIGN_STYLES,
  STUDIO_LANGUAGES,
  STUDIO_MEDIA_ASSETS,
  STUDIO_VARIABLES,
  extractStudioVariables,
  getLanguageDir,
  interpolateStudioVariables,
} from '../../data/studioTemplatesMeta';
import type {
  StudioApiClassification,
  StudioButton,
  StudioCategoryId,
  StudioDesignStyle,
  StudioHeaderType,
  StudioLanguage,
  StudioMediaAssetKey,
  StudioMediaFormat,
  StudioMessageType,
  StudioTemplate,
} from '../../types/studioTemplate';
import { TemplateVisualPreview } from './TemplateVisualPreview';

interface StudioEditorModalProps {
  open: boolean;
  template: StudioTemplate | null;
  mode: 'create' | 'customize';
  onClose: () => void;
  onSave: (template: StudioTemplate, asDraft: boolean) => void;
  onUseTemplate?: (template: StudioTemplate, renderedText: string) => void;
}

const MEDIA_FORMATS: StudioMediaFormat[] = [
  'Image + Text',
  'Product Image + Description',
  'Promotional Banner + Text',
  'Multiple Product Cards',
  'Website Preview + Proposal',
  'Portfolio Image + Proposal',
  'Service Illustration + Text',
  'Order Summary + Image',
  'Delivery Tracking + Timeline',
  'Text Only',
  'Image Header + Message + Buttons',
];

export function StudioEditorModal({
  open,
  template,
  mode,
  onClose,
  onSave,
  onUseTemplate,
}: StudioEditorModalProps) {
  const [mobileView, setMobileView] = useState<'editor' | 'preview'>('editor');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<Exclude<StudioCategoryId, 'all'>>('sales_lead_gen');
  const [subcategory, setSubcategory] = useState('Custom');
  const [description, setDescription] = useState('');
  const [language, setLanguage] = useState<StudioLanguage>('en');
  const [messageType, setMessageType] = useState<StudioMessageType>('media_text');
  const [headerType, setHeaderType] = useState<StudioHeaderType>('image');
  const [mediaFormat, setMediaFormat] = useState<StudioMediaFormat>('Image + Text');
  const [designStyle, setDesignStyle] = useState<StudioDesignStyle>('proposal');
  const [mediaAssetKey, setMediaAssetKey] = useState<StudioMediaAssetKey>('web_proposal');
  const [customMediaUrl, setCustomMediaUrl] = useState('');
  const [headerText, setHeaderText] = useState('');
  const [body, setBody] = useState('');
  const [footer, setFooter] = useState('');
  const [buttons, setButtons] = useState<StudioButton[]>([]);
  const [tagsInput, setTagsInput] = useState('');
  const [apiClassification, setApiClassification] =
    useState<StudioApiClassification>('MARKETING');
  const [error, setError] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setMobileView('editor');

    if (template) {
      const lang = template.language || 'en';
      const variant = template.variants[lang] || template.variants.en || { body: '' };
      setName(mode === 'customize' && template.source === 'builtin' ? `${template.name} (Custom)` : template.name);
      setCategory(template.category);
      setSubcategory(template.subcategory || 'Custom');
      setDescription(template.description || '');
      setLanguage(lang);
      setMessageType(template.messageType);
      setHeaderType(template.headerType);
      setMediaFormat(template.mediaFormat);
      setDesignStyle(template.designStyle);
      setMediaAssetKey(template.mediaAssetKey);
      setCustomMediaUrl(template.customMediaUrl || '');
      setHeaderText(variant.headerText || '');
      setBody(variant.body || '');
      setFooter(variant.footer || '');
      setButtons(variant.buttons || template.buttons || []);
      setTagsInput((template.tags || []).join(', '));
      setApiClassification(template.apiClassification || 'MARKETING');
    } else {
      setName('');
      setCategory('sales_lead_gen');
      setSubcategory('Custom');
      setDescription('');
      setLanguage('en');
      setMessageType('media_text');
      setHeaderType('text');
      setMediaFormat('Image + Text');
      setDesignStyle('minimalist');
      setMediaAssetKey('web_proposal');
      setCustomMediaUrl('');
      setHeaderText('');
      setBody('Hi {{customer_name}}, ');
      setFooter('');
      setButtons([{ id: 'b1', label: 'Reply Now', type: 'quick_reply' }]);
      setTagsInput('');
      setApiClassification('MARKETING');
    }
  }, [open, template, mode]);

  const dir = getLanguageDir(language);
  const detectedVars = useMemo(
    () => extractStudioVariables(`${headerText} ${body} ${footer}`),
    [headerText, body, footer],
  );

  const previewTemplate: StudioTemplate = useMemo(() => {
    const now = new Date().toISOString();
    const isEditingUser = mode === 'customize' && template?.source === 'user';
    return {
      id: isEditingUser && template
        ? template.id
        : `tpl_user_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim() || 'Untitled Template',
      slug: (name.trim() || 'untitled-template').toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      category,
      subcategory: subcategory.trim() || 'Custom',
      description: description.trim() || 'Custom CRM message template.',
      defaultLanguage: language,
      language,
      variants: {
        ...(isEditingUser && template ? template.variants : {}),
        [language]: {
          headerText: headerText.trim() || undefined,
          body,
          footer: footer.trim() || undefined,
          buttons,
        },
      },
      messageType,
      headerType,
      mediaFormat,
      designStyle,
      visualVariant: template?.visualVariant || 'product_hero',
      mediaAssetKey,
      customMediaUrl: customMediaUrl.trim() || undefined,
      visualMeta: template?.visualMeta || { eyebrow: subcategory || 'Preview', headline: name || 'Custom Template' },
      variables: detectedVars,
      sampleData: { ...DEFAULT_SAMPLE_DATA, ...(template?.sampleData || {}) },
      buttons,
      tags: tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 8),
      isFavorite: isEditingUser && template ? template.isFavorite : false,
      usageCount: isEditingUser && template ? template.usageCount : 0,
      createdAt: isEditingUser && template ? template.createdAt : now,
      updatedAt: now,
      source: 'user',
      apiClassification,
      apiStatus: isEditingUser && template ? template.apiStatus : 'draft',
    };
  }, [
    mode,
    template,
    name,
    category,
    subcategory,
    description,
    language,
    headerText,
    body,
    footer,
    buttons,
    messageType,
    headerType,
    mediaFormat,
    designStyle,
    mediaAssetKey,
    customMediaUrl,
    detectedVars,
    tagsInput,
    apiClassification,
  ]);

  if (!open) return null;

  const insertVariable = (varKey: string) => {
    const token = `{{${varKey}}}`;
    const el = bodyRef.current;
    if (!el) {
      setBody((prev) => `${prev}${token}`);
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const next = `${body.slice(0, start)}${token}${body.slice(end)}`;
    setBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const handleAddButton = () => {
    if (buttons.length >= 3) return;
    setButtons((prev) => [
      ...prev,
      { id: `btn_${Date.now().toString(36)}`, label: 'Learn More', type: 'quick_reply' },
    ]);
  };

  const handleCommit = (asDraft: boolean) => {
    setError(null);
    if (!name.trim()) {
      setError('Enter a template name.');
      setMobileView('editor');
      return;
    }
    if (!body.trim()) {
      setError('Enter message body content.');
      setMobileView('editor');
      return;
    }
    onSave({ ...previewTemplate, isDraft: asDraft, apiStatus: asDraft ? 'draft' : 'not_submitted' }, asDraft);
  };

  const renderedHeader = interpolateStudioVariables(headerText, previewTemplate.sampleData);
  const renderedBody = interpolateStudioVariables(body, previewTemplate.sampleData);
  const renderedFooter = interpolateStudioVariables(footer, previewTemplate.sampleData);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[1px] p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="studio-editor-title"
    >
      <div className="w-full max-w-6xl bg-white border border-[#e2e8e4] rounded-2xl shadow-2xl overflow-hidden max-h-[94vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#e2e8e4] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 id="studio-editor-title" className="text-lg font-semibold text-[#111816] truncate">
              {mode === 'create' ? 'Create New CRM Template' : 'Customize Template'}
            </h2>
            <p className="text-xs text-[#607068]">
              CRM visual templates stay separate from official Meta API approvals until submitted.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {/* Mobile View Toggle */}
            <div className="flex lg:hidden items-center gap-1 p-1 bg-[#f2f6f3] rounded-lg">
              <button
                type="button"
                onClick={() => setMobileView('editor')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  mobileView === 'editor' ? 'bg-white text-[#111816] shadow-xs' : 'text-[#4e5d56]'
                }`}
              >
                Editor
              </button>
              <button
                type="button"
                onClick={() => setMobileView('preview')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  mobileView === 'preview' ? 'bg-white text-[#111816] shadow-xs' : 'text-[#4e5d56]'
                }`}
              >
                Preview
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close editor"
              className="p-2 rounded-lg text-[#607068] hover:text-[#111816] hover:bg-[#f4f7f5] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 min-h-0">
          {/* Left Editor Pane */}
          <div
            className={`lg:col-span-7 p-6 space-y-4 lg:border-r lg:border-[#e2e8e4] ${
              mobileView === 'preview' ? 'hidden lg:block' : 'block'
            }`}
          >
            {error && (
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#111816] mb-1">
                  Template Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Summer Launch Follow-up"
                  className="w-full px-3 py-2 text-sm border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#111816] mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as Exclude<StudioCategoryId, 'all'>)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
                >
                  {STUDIO_CATEGORIES.filter((c) => c.id !== 'all').map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#111816] mb-1">Subcategory</label>
                <input
                  type="text"
                  value={subcategory}
                  onChange={(e) => setSubcategory(e.target.value)}
                  placeholder="Follow-up"
                  className="w-full px-3 py-2 text-sm border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#111816] mb-1">Language</label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as StudioLanguage)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
                >
                  {STUDIO_LANGUAGES.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#111816] mb-1">
                  API Classification
                </label>
                <select
                  value={apiClassification}
                  onChange={(e) =>
                    setApiClassification(e.target.value as StudioApiClassification)
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
                >
                  <option value="MARKETING">Marketing</option>
                  <option value="UTILITY">Utility</option>
                  <option value="AUTHENTICATION">Authentication</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#111816] mb-1">
                  Message Type
                </label>
                <select
                  value={messageType}
                  onChange={(e) => setMessageType(e.target.value as StudioMessageType)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
                >
                  <option value="media_text">Media + Text</option>
                  <option value="text_only">Text Only</option>
                  <option value="interactive">Interactive</option>
                  <option value="proposal">Proposal</option>
                  <option value="notification">Notification</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#111816] mb-1">
                  Design Style
                </label>
                <select
                  value={designStyle}
                  onChange={(e) => setDesignStyle(e.target.value as StudioDesignStyle)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
                >
                  {Object.entries(STUDIO_DESIGN_STYLES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#111816] mb-1">
                  Header Format
                </label>
                <select
                  value={headerType}
                  onChange={(e) => setHeaderType(e.target.value as StudioHeaderType)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
                >
                  <option value="none">None</option>
                  <option value="text">Text</option>
                  <option value="image">Image</option>
                  <option value="video">Video</option>
                  <option value="document">Document</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#111816] mb-1">
                  Media Format
                </label>
                <select
                  value={mediaFormat}
                  onChange={(e) => setMediaFormat(e.target.value as StudioMediaFormat)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
                >
                  {MEDIA_FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#111816] mb-1">
                  Built-in Studio Visual
                </label>
                <select
                  value={mediaAssetKey}
                  onChange={(e) => setMediaAssetKey(e.target.value as StudioMediaAssetKey)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
                >
                  <option value="none">None / Minimal</option>
                  {Object.entries(STUDIO_MEDIA_ASSETS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111816] mb-1">
                Custom Image URL (optional)
              </label>
              <input
                type="url"
                value={customMediaUrl}
                onChange={(e) => setCustomMediaUrl(e.target.value)}
                placeholder="https://example.com/product-banner.jpg"
                className="w-full px-3 py-2 text-sm border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111816] mb-1">Header Text</label>
              <input
                type="text"
                dir={dir}
                value={headerText}
                onChange={(e) => setHeaderText(e.target.value)}
                placeholder="Short bold headline"
                className="w-full px-3 py-2 text-sm border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
              />
            </div>

            {/* Body + Variable Insertion */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[#111816]">Message Content</label>
                <span className="text-[11px] font-mono text-[#6c7c74] tabular-nums">
                  {body.length} chars
                </span>
              </div>
              <textarea
                ref={bodyRef}
                dir={dir}
                rows={5}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write a clear, natural business message…"
                className="w-full px-3.5 py-2.5 text-sm border border-[#e2e8e4] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a] resize-y leading-relaxed"
              />
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                <span className="text-[11px] text-[#607068] mr-1">Insert variable:</span>
                {STUDIO_VARIABLES.slice(0, 10).map((v) => (
                  <button
                    key={v.key}
                    type="button"
                    onClick={() => insertVariable(v.key)}
                    className="px-2 py-0.5 text-[11px] font-mono text-[#0b5d44] bg-[#eefaf2] rounded hover:bg-[#dcfce7] cursor-pointer"
                  >
                    {`{{${v.key}}}`}
                  </button>
                ))}
              </div>
            </div>

            {/* CTA Buttons */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[#111816]">
                  CTA Buttons ({buttons.length}/3)
                </label>
                {buttons.length < 3 && (
                  <button
                    type="button"
                    onClick={handleAddButton}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#16a34a] hover:text-[#15803d] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add button
                  </button>
                )}
              </div>
              {buttons.map((btn, idx) => (
                <div key={btn.id} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={btn.type}
                    onChange={(e) =>
                      setButtons((prev) =>
                        prev.map((b, i) =>
                          i === idx ? { ...b, type: e.target.value as StudioButton['type'] } : b,
                        ),
                      )
                    }
                    className="col-span-4 px-2 py-1.5 text-xs bg-white border border-[#e2e8e4] rounded-lg"
                  >
                    <option value="quick_reply">Quick Reply</option>
                    <option value="url">Website URL</option>
                    <option value="phone">Phone Call</option>
                  </select>
                  <input
                    type="text"
                    value={btn.label}
                    onChange={(e) =>
                      setButtons((prev) =>
                        prev.map((b, i) => (i === idx ? { ...b, label: e.target.value } : b)),
                      )
                    }
                    placeholder="Button label"
                    className="col-span-7 px-2.5 py-1.5 text-xs border border-[#e2e8e4] rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => setButtons((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Remove button"
                    className="col-span-1 p-1.5 text-[#607068] hover:text-red-700 cursor-pointer flex justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#111816] mb-1">Footer</label>
                <input
                  type="text"
                  dir={dir}
                  value={footer}
                  onChange={(e) => setFooter(e.target.value)}
                  placeholder="Reply STOP to opt out"
                  className="w-full px-3 py-2 text-sm border border-[#e2e8e4] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#111816] mb-1">
                  Tags (comma separated)
                </label>
                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="proposal, web-dev, warm"
                  className="w-full px-3 py-2 text-sm border border-[#e2e8e4] rounded-lg"
                />
              </div>
            </div>
          </div>

          {/* Right Live Preview Pane */}
          <div
            className={`lg:col-span-5 p-6 bg-[#f8faf9] space-y-3 ${
              mobileView === 'editor' ? 'hidden lg:block' : 'block'
            }`}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#111816]">Live Preview</span>
              <span className="text-[#607068]">Sample data</span>
            </div>

            <div className="rounded-2xl overflow-hidden border border-[#dfd8cc] bg-[#efeae2] p-4 min-h-[340px] flex flex-col justify-center">
              <div
                dir={dir}
                className="bg-white rounded-xl rounded-tl-xs shadow-sm border border-black/5 overflow-hidden w-full"
              >
                {mediaFormat !== 'Text Only' && (
                  <div className="border-b border-[#eef2f0]">
                    <TemplateVisualPreview
                      template={previewTemplate}
                      sampleData={previewTemplate.sampleData}
                      compact={false}
                    />
                  </div>
                )}
                <div className="px-4 py-3 space-y-1.5">
                  {renderedHeader && (
                    <div className="text-[14px] font-semibold text-[#111816] leading-snug">
                      {renderedHeader}
                    </div>
                  )}
                  <div className="text-[13.5px] text-[#111b21] whitespace-pre-wrap break-words leading-relaxed">
                    {renderedBody || 'Your live message preview will appear here…'}
                  </div>
                  {renderedFooter && (
                    <div className="text-[11px] text-[#667781] pt-0.5">{renderedFooter}</div>
                  )}
                  <div className="flex items-center justify-end gap-1 text-[10.5px] text-[#667781]">
                    <span className="font-mono">10:24</span>
                    <CheckCheck className="w-3.5 h-3.5 text-[#53bdeb]" />
                  </div>
                </div>
                {buttons.length > 0 && (
                  <div className="border-t border-[#e9edef] divide-y divide-[#e9edef]">
                    {buttons.map((btn) => (
                      <div
                        key={btn.id}
                        className="py-2 text-center text-[12.5px] font-medium text-[#027eb5] flex items-center justify-center gap-1.5"
                      >
                        {btn.type === 'url' ? (
                          <ExternalLink className="w-3.5 h-3.5" />
                        ) : btn.type === 'phone' ? (
                          <Phone className="w-3.5 h-3.5" />
                        ) : (
                          <Reply className="w-3.5 h-3.5" />
                        )}
                        <span>{btn.label}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {detectedVars.length > 0 && (
              <div className="text-xs text-[#607068]">
                Variables used:{' '}
                <span className="font-mono text-[#0b5d44]">
                  {detectedVars.map((v) => `{{${v}}}`).join(', ')}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#e2e8e4] bg-white flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] cursor-pointer min-h-[40px]"
          >
            Cancel
          </button>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleCommit(true)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] cursor-pointer min-h-[40px]"
            >
              <Save className="w-4 h-4 text-[#4e5d56]" />
              Save as Draft
            </button>
            <button
              type="button"
              onClick={() => handleCommit(false)}
              className="inline-flex items-center justify-center gap-2 px-5 py-2 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] cursor-pointer min-h-[40px]"
            >
              Save Template
            </button>
            {onUseTemplate && (
              <button
                type="button"
                onClick={() => {
                  if (!body.trim()) {
                    setError('Enter message body content.');
                    return;
                  }
                  onUseTemplate(previewTemplate, [renderedHeader, renderedBody].filter(Boolean).join('\n\n'));
                }}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-[#0b5d44] bg-[#eefaf2] border border-[#b7e4c7] rounded-lg hover:bg-[#dcfce7] cursor-pointer min-h-[40px]"
              >
                <Send className="w-4 h-4" />
                Send Now
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
