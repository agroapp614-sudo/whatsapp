import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  Briefcase,
  Building2,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  Eye,
  Gift,
  Globe,
  GraduationCap,
  Handshake,
  Headphones,
  Heart,
  LayoutGrid,
  Loader2,
  Mail,
  Megaphone,
  Package,
  Pencil,
  Plus,
  Receipt,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Stethoscope,
  Target,
  Trash2,
  TrendingUp,
  Truck,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  DEFAULT_SAMPLE_DATA,
  STUDIO_CATEGORIES,
  STUDIO_LANGUAGES,
  interpolateStudioVariables,
  templateMatchesCategory,
} from '../../data/studioTemplates';
import { api } from '../../lib/api';
import { studioTemplateToMetaPayload } from '../../lib/studioToMeta';
import type { MetaTemplate, WhatsAppAccount } from '../../types';
import {
  deleteUserStudioTemplate,
  duplicateStudioTemplate,
  exportStudioTemplatesJson,
  loadStudioTemplates,
  parseImportedStudioTemplates,
  recordStudioTemplateUsage,
  saveUserStudioTemplate,
  toggleArchiveStudioTemplate,
  toggleStudioFavorite,
} from '../../lib/studioStorage';
import type {
  StudioCategoryId,
  StudioLanguage,
  StudioMessageType,
  StudioTemplate,
} from '../../types/studioTemplate';
import { ConfirmDialog } from '../ConfirmDialog';
import { StudioEditorModal } from './StudioEditorModal';
import { StudioPreviewModal } from './StudioPreviewModal';
import { TemplateVisualPreview } from './TemplateVisualPreview';

interface TemplateStudioViewProps {
  accountId?: string;
  accounts?: WhatsAppAccount[];
  verifiedTemplates?: MetaTemplate[];
  onAccountChange?: (accountId: string) => void;
  onUseTemplate: (renderedText: string) => void;
  onUseApprovedMetaTemplate?: (name: string, language: string, accountId: string) => void;
  onCustomizeForMeta?: (template: StudioTemplate, lang: StudioLanguage) => void;
  onSubmittedToMeta?: (template: MetaTemplate, toastMessage: string) => void;
  onOpenMetaTemplates?: () => void;
}

type QuickView = 'all' | 'favorites' | 'recent' | 'mine' | 'archived';
type SortMode = 'popular' | 'newest' | 'recent';
type FormatFilter = 'all' | 'visual' | 'text';

const CATEGORY_ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  LayoutGrid,
  Target,
  Briefcase,
  TrendingUp,
  Globe,
  Mail,
  Clock,
  Headphones,
  ShoppingBag,
  Receipt,
  Truck,
  ShoppingCart,
  Megaphone,
  CreditCard,
  Heart,
  Sparkles,
  Package,
  Building2,
  Stethoscope,
  GraduationCap,
  UserPlus,
  CalendarCheck,
  Handshake,
  CalendarDays,
  Gift,
};

function renderCategoryIcon(iconName: string, className = 'w-4 h-4 shrink-0') {
  const Icon = CATEGORY_ICON_MAP[iconName] || LayoutGrid;
  return <Icon className={className} />;
}

export function TemplateStudioView({
  accountId = '',
  verifiedTemplates = [],
  onUseTemplate,
  onUseApprovedMetaTemplate,
  onCustomizeForMeta,
  onSubmittedToMeta,
  onOpenMetaTemplates,
}: TemplateStudioViewProps) {
  const [templates, setTemplates] = useState<StudioTemplate[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<StudioCategoryId>('all');
  const [quickView, setQuickView] = useState<QuickView>('all');
  const [search, setSearch] = useState('');
  const [languageFilter, setLanguageFilter] = useState<'all' | StudioLanguage>('all');
  const [messageTypeFilter, setMessageTypeFilter] = useState<'all' | StudioMessageType>('all');
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('popular');

  const [previewTarget, setPreviewTarget] = useState<StudioTemplate | null>(null);
  const [editorState, setEditorState] = useState<{
    open: boolean;
    mode: 'create' | 'customize';
    template: StudioTemplate | null;
  }>({ open: false, mode: 'create', template: null });
  const [deleteTarget, setDeleteTarget] = useState<StudioTemplate | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setTemplates(loadStudioTemplates());
  }, []);

  useEffect(() => {
    if (!previewTarget) return;
    const latest = templates.find((t) => t.id === previewTarget.id);
    if (latest) {
      setPreviewTarget(latest);
    }
  }, [templates, previewTarget]);

  const activeTemplates = useMemo(
    () => templates.filter((t) => !t.isArchived),
    [templates],
  );

  const stats = useMemo(() => {
    const categoriesCount = STUDIO_CATEGORIES.filter((c) => c.id !== 'all').length;
    const myCount = activeTemplates.filter((t) => t.source === 'user').length;
    const favoriteCount = activeTemplates.filter((t) => t.isFavorite).length;
    const recentCount = activeTemplates.filter((t) => Boolean(t.lastUsedAt)).length;
    const archivedCount = templates.filter((t) => Boolean(t.isArchived)).length;
    return {
      total: activeTemplates.length,
      categories: categoriesCount,
      mine: myCount,
      favorites: favoriteCount,
      recent: recentCount,
      archived: archivedCount,
    };
  }, [templates, activeTemplates]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const cat of STUDIO_CATEGORIES) {
      if (cat.id === 'all') {
        counts[cat.id] = activeTemplates.length;
      } else {
        counts[cat.id] = activeTemplates.filter((t) =>
          templateMatchesCategory(t, cat.id),
        ).length;
      }
    }
    return counts;
  }, [activeTemplates]);

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();

    const list = templates.filter((tpl) => {
      if (quickView === 'archived') {
        if (!tpl.isArchived) return false;
      } else {
        if (tpl.isArchived) return false;
        if (quickView === 'favorites' && !tpl.isFavorite) return false;
        if (quickView === 'recent' && !tpl.lastUsedAt) return false;
        if (quickView === 'mine' && tpl.source !== 'user') return false;
      }

      if (quickView === 'all' && selectedCategory !== 'all') {
        if (!templateMatchesCategory(tpl, selectedCategory)) return false;
      }

      if (languageFilter !== 'all' && !tpl.variants[languageFilter]) {
        return false;
      }

      if (messageTypeFilter !== 'all' && tpl.messageType !== messageTypeFilter) {
        return false;
      }

      if (formatFilter === 'visual' && tpl.mediaFormat === 'Text Only') return false;
      if (formatFilter === 'text' && tpl.mediaFormat !== 'Text Only') return false;

      if (q) {
        const variantBodies = Object.values(tpl.variants)
          .map((v) => `${v?.headerText || ''} ${v?.body || ''} ${v?.footer || ''}`)
          .join(' ')
          .toLowerCase();
        const catLabel =
          STUDIO_CATEGORIES.find((c) => c.id === tpl.category)?.label.toLowerCase() || '';
        const haystack = [
          tpl.name,
          tpl.subcategory,
          tpl.description,
          tpl.mediaFormat,
          catLabel,
          tpl.tags.join(' '),
          variantBodies,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'recent') {
        const ta = a.lastUsedAt ? new Date(a.lastUsedAt).getTime() : 0;
        const tb = b.lastUsedAt ? new Date(b.lastUsedAt).getTime() : 0;
        if (tb !== ta) return tb - ta;
        return (b.usageCount || 0) - (a.usageCount || 0);
      }
      if (sortMode === 'newest') {
        if (a.source !== b.source) return a.source === 'user' ? -1 : 1;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      }
      return (b.usageCount || 0) - (a.usageCount || 0);
    });
  }, [
    templates,
    quickView,
    selectedCategory,
    languageFilter,
    messageTypeFilter,
    formatFilter,
    search,
    sortMode,
  ]);

  const hasActiveFilters =
    Boolean(search.trim()) ||
    languageFilter !== 'all' ||
    messageTypeFilter !== 'all' ||
    formatFilter !== 'all' ||
    selectedCategory !== 'all' ||
    quickView !== 'all';

  const handleClearFilters = () => {
    setSearch('');
    setLanguageFilter('all');
    setMessageTypeFilter('all');
    setFormatFilter('all');
    setSelectedCategory('all');
    setQuickView('all');
  };

  const handleSelectCategory = (id: StudioCategoryId) => {
    setQuickView('all');
    setSelectedCategory(id);
  };

  const handleSelectQuickView = (view: QuickView) => {
    setQuickView(view);
    if (view !== 'all') {
      setSelectedCategory('all');
    }
  };

  const handleToggleFavorite = (id: string) => {
    setTemplates((prev) => toggleStudioFavorite(prev, id));
  };

  const handleDuplicate = (source: StudioTemplate) => {
    setTemplates((prev) => {
      const { templates: next } = duplicateStudioTemplate(prev, source);
      return next;
    });
    setFeedback({
      type: 'success',
      text: `Duplicated "${source.name}" into My Templates as an editable draft.`,
    });
  };

  const handleToggleArchive = (tpl: StudioTemplate) => {
    setTemplates((prev) => toggleArchiveStudioTemplate(prev, tpl.id));
    setFeedback({
      type: 'success',
      text: tpl.isArchived
        ? `Restored "${tpl.name}" to the marketplace.`
        : `Archived "${tpl.name}". View it anytime under Archived.`,
    });
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    setTemplates((prev) => deleteUserStudioTemplate(prev, deleteTarget.id));
    if (previewTarget?.id === deleteTarget.id) {
      setPreviewTarget(null);
    }
    setFeedback({
      type: 'success',
      text: `Deleted custom template "${deleteTarget.name}".`,
    });
    setDeleteTarget(null);
  };

  const handleSaveEditor = (draft: StudioTemplate, asDraft: boolean) => {
    setTemplates((prev) => saveUserStudioTemplate(prev, draft));
    setEditorState({ open: false, mode: 'create', template: null });
    setQuickView('mine');
    setSelectedCategory('all');
    setFeedback({
      type: 'success',
      text: asDraft
        ? `Saved "${draft.name}" as a draft in My Templates.`
        : `Saved "${draft.name}" to My Templates.`,
    });
  };

  const findMetaMatch = (
    tpl: StudioTemplate,
    preferredLang?: StudioLanguage,
  ): MetaTemplate | undefined => {
    const lang =
      preferredLang ||
      (languageFilter !== 'all' && tpl.variants[languageFilter] ? languageFilter : tpl.language);
    const metaPayload = studioTemplateToMetaPayload(tpl, lang);
    return verifiedTemplates.find(
      (vt) => vt.name === metaPayload.name && vt.language === metaPayload.language,
    );
  };

  const handleSubmitForApproval = async (
    tpl: StudioTemplate,
    preferredLang?: StudioLanguage,
  ) => {
    if (!accountId) {
      setFeedback({
        type: 'error',
        text: 'Select a connected WhatsApp Business Account at the top of the page before submitting for Meta approval.',
      });
      return;
    }

    const lang =
      preferredLang ||
      (languageFilter !== 'all' && tpl.variants[languageFilter] ? languageFilter : tpl.language);
    const metaPayload = studioTemplateToMetaPayload(tpl, lang);

    setSubmittingId(tpl.id);
    setFeedback(null);
    try {
      const res = await api.submitTemplate({
        accountId,
        name: metaPayload.name,
        category: metaPayload.category,
        language: metaPayload.language,
        headerText: metaPayload.headerText || undefined,
        bodyText: metaPayload.bodyText,
        footerText: metaPayload.footerText || undefined,
        sampleVars: metaPayload.sampleVars,
        bodyExamples: metaPayload.sampleVars,
      });

      const returnedStatus = (res.template.status || 'PENDING').toUpperCase();
      setTemplates((prev) => recordStudioTemplateUsage(prev, tpl.id));
      setPreviewTarget(null);

      const msg =
        returnedStatus === 'APPROVED'
          ? `Submitted "${metaPayload.name}" to Meta — status APPROVED and ready in Verified Templates.`
          : 'Submitted to Meta for approval — moved to Verified Templates (Pending).';

      if (onSubmittedToMeta) {
        onSubmittedToMeta(res.template, msg);
      } else {
        setFeedback({ type: 'success', text: msg });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to submit template to Meta Graph API.',
      });
    } finally {
      setSubmittingId(null);
    }
  };

  const handleUseFromTemplate = (tpl: StudioTemplate, explicitText?: string) => {
    const matched = findMetaMatch(tpl);
    if (matched && matched.status.toUpperCase() === 'APPROVED' && onUseApprovedMetaTemplate && accountId) {
      setTemplates((prev) => recordStudioTemplateUsage(prev, tpl.id));
      setPreviewTarget(null);
      setEditorState({ open: false, mode: 'create', template: null });
      onUseApprovedMetaTemplate(matched.name, matched.language, accountId);
      return;
    }

    setTemplates((prev) => recordStudioTemplateUsage(prev, tpl.id));
    const lang =
      languageFilter !== 'all' && tpl.variants[languageFilter]
        ? languageFilter
        : tpl.language || tpl.defaultLanguage || 'en';
    const variant = tpl.variants[lang] || tpl.variants.en || Object.values(tpl.variants)[0];
    const sampleData = { ...DEFAULT_SAMPLE_DATA, ...(tpl.sampleData || {}) };
    const rendered =
      explicitText ||
      [
        interpolateStudioVariables(variant?.headerText || '', sampleData),
        interpolateStudioVariables(variant?.body || '', sampleData),
      ]
        .filter(Boolean)
        .join('\n\n');

    setPreviewTarget(null);
    setEditorState({ open: false, mode: 'create', template: null });
    onUseTemplate(rendered);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const { templates: imported, error } = parseImportedStudioTemplates(text, file.name);
      if (error || imported.length === 0) {
        setFeedback({
          type: 'error',
          text: error || 'Could not import templates from this file.',
        });
        return;
      }
      setTemplates((prev) => {
        let next = prev;
        for (const item of imported) {
          next = saveUserStudioTemplate(next, item);
        }
        return next;
      });
      setQuickView('mine');
      setSelectedCategory('all');
      setFeedback({
        type: 'success',
        text: `Imported ${imported.length} template${imported.length === 1 ? '' : 's'} into My Templates.`,
      });
    } catch {
      setFeedback({
        type: 'error',
        text: 'Unable to read the selected file. Please choose a valid .json template file.',
      });
    }
  };

  const activeCategoryMeta = useMemo(
    () => STUDIO_CATEGORIES.find((c) => c.id === selectedCategory) || STUDIO_CATEGORIES[0],
    [selectedCategory],
  );

  const activeHeading =
    quickView === 'favorites'
      ? 'Favorite Templates'
      : quickView === 'recent'
        ? 'Recently Used'
        : quickView === 'mine'
          ? 'My Templates'
          : quickView === 'archived'
            ? 'Archived Templates'
            : activeCategoryMeta.label;

  return (
    <div className="space-y-6">
      {/* Hidden JSON import input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleImportFile}
        className="hidden"
        aria-hidden="true"
      />

      {/* Marketplace Header */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111816]">
            Message Template Studio
          </h1>
          <p className="text-sm text-[#4e5d56] mt-1">
            Discover, customize and send beautiful business messages.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] transition-colors cursor-pointer min-h-[40px] whitespace-nowrap"
          >
            <Upload className="w-4 h-4 text-[#4e5d56]" />
            Import Templates
          </button>
          <button
            type="button"
            onClick={() => {
              exportStudioTemplatesJson(templates.filter((t) => !t.isArchived));
              setFeedback({
                type: 'success',
                text: `Exported ${stats.total} studio templates as JSON.`,
              });
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] transition-colors cursor-pointer min-h-[40px] whitespace-nowrap"
          >
            <Download className="w-4 h-4 text-[#4e5d56]" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => setEditorState({ open: true, mode: 'create', template: null })}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] transition-colors cursor-pointer min-h-[40px] whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Create New Template
          </button>
        </div>
      </div>

      {/* 5-Metric Overview Strip */}
      <section className="bg-white border border-[#e2e8e4] rounded-xl grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 divide-[#e2e8e4]">
        {[
          { label: 'Total Templates', value: stats.total, onClick: () => handleSelectQuickView('all') },
          { label: 'Available Categories', value: stats.categories, onClick: () => handleSelectCategory('all') },
          { label: 'My Templates', value: stats.mine, onClick: () => handleSelectQuickView('mine') },
          { label: 'Favorite Templates', value: stats.favorites, onClick: () => handleSelectQuickView('favorites') },
          { label: 'Recently Used', value: stats.recent, onClick: () => handleSelectQuickView('recent') },
        ].map((metric, idx) => (
          <button
            key={metric.label}
            type="button"
            onClick={metric.onClick}
            className={`px-5 py-4 text-left hover:bg-[#f8faf9] transition-colors cursor-pointer ${
              idx > 0 ? 'lg:border-l lg:border-[#e2e8e4]' : ''
            } ${idx === 4 ? 'col-span-2 sm:col-span-1' : ''}`}
          >
            <div className="text-xs text-[#607068] truncate">{metric.label}</div>
            <div className="text-2xl font-semibold font-mono text-[#111816] tabular-nums mt-1">
              {metric.value}
            </div>
          </button>
        ))}
      </section>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm ${
            feedback.type === 'success'
              ? 'bg-[#eefaf2] border-[#b7e4c7] text-[#0b5d44]'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="break-words">{feedback.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            className="p-1 rounded hover:bg-black/5 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Split: Category Navigation Rail + Marketplace Content */}
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Desktop Category Rail */}
        <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-white border border-[#e2e8e4] rounded-xl overflow-hidden lg:sticky lg:top-6">
          <div className="p-3 border-b border-[#e2e8e4] space-y-0.5">
            <div className="px-2.5 py-1 text-[11px] font-medium text-[#6c7c74] uppercase tracking-wider">
              Collections
            </div>
            {(
              [
                { id: 'favorites', label: 'Favorites', count: stats.favorites, icon: Heart },
                { id: 'recent', label: 'Recently Used', count: stats.recent, icon: Clock },
                { id: 'mine', label: 'My Templates', count: stats.mine, icon: Pencil },
                { id: 'archived', label: 'Archived', count: stats.archived, icon: Archive },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = quickView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectQuickView(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-sm cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#eefaf2] text-[#0b5d44] font-medium'
                      : 'text-[#4e5d56] hover:bg-[#f4f7f5] hover:text-[#111816]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#16a34a]' : ''}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="font-mono text-xs text-[#6c7c74] tabular-nums">
                    {item.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="p-3 space-y-0.5 max-h-[540px] overflow-y-auto crm-scroll">
            <div className="px-2.5 py-1 text-[11px] font-medium text-[#6c7c74] uppercase tracking-wider">
              Categories
            </div>
            {STUDIO_CATEGORIES.map((cat) => {
              const active = quickView === 'all' && selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleSelectCategory(cat.id)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[13px] cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#eefaf2] text-[#0b5d44] font-medium'
                      : 'text-[#4e5d56] hover:bg-[#f4f7f5] hover:text-[#111816]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {renderCategoryIcon(
                      cat.iconName,
                      `w-4 h-4 shrink-0 ${active ? 'text-[#16a34a]' : 'text-[#6c7c74]'}`,
                    )}
                    <span className="truncate">{cat.shortLabel === 'All' ? 'All Templates' : cat.label}</span>
                  </span>
                  <span className="font-mono text-[11px] text-[#6c7c74] tabular-nums shrink-0">
                    {categoryCounts[cat.id] || 0}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Marketplace Area */}
        <div className="flex-1 min-w-0 w-full space-y-4">
          {/* Mobile Quick Views & Category Strip */}
          <div className="lg:hidden space-y-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {(
                [
                  { id: 'all', label: 'All', count: stats.total },
                  { id: 'favorites', label: 'Favorites', count: stats.favorites },
                  { id: 'recent', label: 'Recent', count: stats.recent },
                  { id: 'mine', label: 'My Templates', count: stats.mine },
                  { id: 'archived', label: 'Archived', count: stats.archived },
                ] as const
              ).map((item) => {
                const active = quickView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectQuickView(item.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#111816] text-white border-[#111816]'
                        : 'bg-white text-[#4e5d56] border-[#e2e8e4]'
                    }`}
                  >
                    {item.label} <span className="font-mono opacity-75 ml-0.5">{item.count}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {STUDIO_CATEGORIES.map((cat) => {
                const active = quickView === 'all' && selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => handleSelectCategory(cat.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#eefaf2] text-[#0b5d44] border-[#b7e4c7] font-medium'
                        : 'bg-white text-[#4e5d56] border-[#e2e8e4]'
                    }`}
                  >
                    {renderCategoryIcon(cat.iconName, 'w-3.5 h-3.5 shrink-0')}
                    {cat.shortLabel}
                    <span className="font-mono text-[11px] opacity-70">
                      {categoryCounts[cat.id] || 0}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="bg-white border border-[#e2e8e4] rounded-xl p-4 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#6c7c74] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search templates by name, keyword, category, or message content…"
                className="w-full pl-10 pr-9 py-2.5 text-sm bg-[#f8faf9] border border-[#e2e8e4] rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#6c7c74] hover:text-[#111816] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={languageFilter}
                onChange={(e) => setLanguageFilter(e.target.value as 'all' | StudioLanguage)}
                aria-label="Filter by language"
                className="px-3 py-1.5 text-xs bg-white border border-[#e2e8e4] rounded-lg text-[#111816] focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
              >
                <option value="all">All Languages</option>
                {STUDIO_LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>

              <select
                value={messageTypeFilter}
                onChange={(e) =>
                  setMessageTypeFilter(e.target.value as 'all' | StudioMessageType)
                }
                aria-label="Filter by message type"
                className="px-3 py-1.5 text-xs bg-white border border-[#e2e8e4] rounded-lg text-[#111816] focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
              >
                <option value="all">All Types</option>
                <option value="media_text">Media + Text</option>
                <option value="proposal">Proposal</option>
                <option value="notification">Notification</option>
                <option value="interactive">Interactive</option>
                <option value="text_only">Text Only</option>
              </select>

              <select
                value={formatFilter}
                onChange={(e) => setFormatFilter(e.target.value as FormatFilter)}
                aria-label="Filter by format"
                className="px-3 py-1.5 text-xs bg-white border border-[#e2e8e4] rounded-lg text-[#111816] focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a]"
              >
                <option value="all">All Formats</option>
                <option value="visual">Visual / Media Cards</option>
                <option value="text">Text Only</option>
              </select>

              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                aria-label="Sort templates"
                className="px-3 py-1.5 text-xs bg-white border border-[#e2e8e4] rounded-lg text-[#111816] focus:outline-none focus:ring-2 focus:ring-[#16a34a]/25 focus:border-[#16a34a] ml-auto"
              >
                <option value="popular">Sort: Popular</option>
                <option value="newest">Sort: Newest</option>
                <option value="recent">Sort: Recently Used</option>
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="text-xs font-medium text-[#0b5d44] hover:underline px-2 py-1 cursor-pointer"
                >
                  Reset filters
                </button>
              )}
            </div>
          </div>

          {/* Section Subheader */}
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[#111816] truncate">
                {activeHeading}
              </h2>
              <p className="text-xs text-[#607068]">
                <span className="font-mono tabular-nums">{filteredTemplates.length}</span>{' '}
                template{filteredTemplates.length === 1 ? '' : 's'} shown
                {quickView === 'all' && selectedCategory !== 'all'
                  ? ` · ${activeCategoryMeta.description}`
                  : ' · Proposal and campaign metrics shown on cards are illustrative'}
              </p>
            </div>
          </div>

          {/* Marketplace Card Grid */}
          {filteredTemplates.length === 0 ? (
            <div className="bg-white border border-[#e2e8e4] rounded-xl px-6 py-16 text-center">
              <LayoutGrid className="w-8 h-8 text-[#9aa8a1] mx-auto mb-3" />
              <p className="text-sm font-semibold text-[#111816]">No templates match this view</p>
              <p className="text-sm text-[#4e5d56] max-w-md mx-auto mt-1">
                {quickView === 'favorites'
                  ? 'Tap the heart icon on any template to save it here for quick access.'
                  : quickView === 'recent'
                    ? 'Templates you open in Message Sender will appear here.'
                    : quickView === 'mine'
                      ? 'Create a custom template, duplicate a built-in one, or import a JSON file.'
                      : quickView === 'archived'
                        ? 'Templates you archive will be stored safely here.'
                        : 'Try clearing your search or choosing a different category.'}
              </p>
              <div className="mt-4 flex items-center justify-center gap-2.5 flex-wrap">
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleClearFilters}
                    className="px-4 py-2 text-sm font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] cursor-pointer"
                  >
                    Show All Templates
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditorState({ open: true, mode: 'create', template: null })}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Create New Template
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredTemplates.map((tpl) => {
                const catLabel =
                  STUDIO_CATEGORIES.find((c) => c.id === tpl.category)?.shortLabel ||
                  tpl.category;
                const displayLangs = STUDIO_LANGUAGES.filter((l) => Boolean(tpl.variants[l.id]))
                  .map((l) => l.shortLabel)
                  .join(' / ');
                const sampleData = { ...DEFAULT_SAMPLE_DATA, ...(tpl.sampleData || {}) };

                return (
                  <article
                    key={tpl.id}
                    className="group bg-white border border-[#e2e8e4] rounded-xl overflow-hidden flex flex-col hover:border-[#b7e4c7] hover:shadow-sm transition-all"
                  >
                    {/* Visual Thumbnail */}
                    <button
                      type="button"
                      onClick={() => setPreviewTarget(tpl)}
                      className="block w-full text-left border-b border-[#eef2f0] cursor-pointer focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#16a34a]/30"
                      aria-label={`Preview ${tpl.name}`}
                    >
                      <TemplateVisualPreview template={tpl} sampleData={sampleData} compact />
                    </button>

                    {/* Content */}
                    <div className="p-4 flex-1 flex flex-col gap-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-[#111816] leading-snug line-clamp-1">
                            {tpl.name}
                          </h3>
                          <div className="text-[11.5px] text-[#607068] truncate mt-0.5">
                            {catLabel} · {tpl.subcategory}
                            {tpl.source === 'user' && (
                              <span className="text-[#0b5d44] font-medium">
                                {' '}
                                · {tpl.isDraft ? 'Draft' : 'Custom'}
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleToggleFavorite(tpl.id)}
                          aria-label={
                            tpl.isFavorite
                              ? `Remove ${tpl.name} from favorites`
                              : `Add ${tpl.name} to favorites`
                          }
                          className={`p-1.5 rounded-lg cursor-pointer shrink-0 transition-colors ${
                            tpl.isFavorite
                              ? 'text-rose-600 bg-rose-50 hover:bg-rose-100'
                              : 'text-[#8c9b94] hover:text-rose-600 hover:bg-[#f4f7f5]'
                          }`}
                        >
                          <Heart
                            className={`w-4 h-4 ${tpl.isFavorite ? 'fill-rose-500' : ''}`}
                          />
                        </button>
                      </div>

                      <p className="text-xs text-[#4e5d56] leading-relaxed line-clamp-2 flex-1">
                        {tpl.description}
                      </p>

                      {/* Unboxed Metadata Line */}
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#607068] pt-1">
                        <span className="truncate">{tpl.mediaFormat}</span>
                        <span className="font-mono tabular-nums shrink-0">
                          {tpl.usageCount} uses
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#6c7c74]">
                        <span className="truncate">{displayLangs}</span>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDuplicate(tpl)}
                            title="Duplicate as custom template"
                            aria-label={`Duplicate ${tpl.name}`}
                            className="p-1 rounded text-[#6c7c74] hover:text-[#111816] hover:bg-[#f2f6f3] cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleArchive(tpl)}
                            title={tpl.isArchived ? 'Restore template' : 'Archive template'}
                            aria-label={
                              tpl.isArchived ? `Restore ${tpl.name}` : `Archive ${tpl.name}`
                            }
                            className="p-1 rounded text-[#6c7c74] hover:text-[#111816] hover:bg-[#f2f6f3] cursor-pointer"
                          >
                            {tpl.isArchived ? (
                              <ArchiveRestore className="w-3.5 h-3.5" />
                            ) : (
                              <Archive className="w-3.5 h-3.5" />
                            )}
                          </button>
                          {tpl.source === 'user' && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(tpl)}
                              title="Delete custom template"
                              aria-label={`Delete ${tpl.name}`}
                              className="p-1 rounded text-[#6c7c74] hover:text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Card Action Bar — Clean 2-Row Layout (No Clipping) */}
                    {(() => {
                      const metaMatch = findMetaMatch(tpl);
                      const metaStatus = metaMatch?.status.toUpperCase();
                      const isSubmitting = submittingId === tpl.id;
                      const activeLang: StudioLanguage =
                        languageFilter !== 'all' && tpl.variants[languageFilter]
                          ? languageFilter
                          : tpl.language || tpl.defaultLanguage || 'en';

                      return (
                        <div className="px-3.5 py-3 border-t border-[#eef2f0] bg-[#fbfcfb] space-y-2">
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setPreviewTarget(tpl)}
                              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] cursor-pointer whitespace-nowrap min-h-[34px]"
                            >
                              <Eye className="w-3.5 h-3.5 text-[#4e5d56] shrink-0" />
                              Preview
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (onCustomizeForMeta) {
                                  onCustomizeForMeta(tpl, activeLang);
                                } else {
                                  setEditorState({ open: true, mode: 'customize', template: tpl });
                                }
                              }}
                              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-[#111816] bg-white border border-[#e2e8e4] rounded-lg hover:bg-[#f4f7f5] cursor-pointer whitespace-nowrap min-h-[34px]"
                            >
                              <Pencil className="w-3.5 h-3.5 text-[#4e5d56] shrink-0" />
                              Customize
                            </button>
                          </div>

                          {metaStatus === 'APPROVED' ? (
                            <button
                              type="button"
                              onClick={() => handleUseFromTemplate(tpl)}
                              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] cursor-pointer whitespace-nowrap min-h-[36px]"
                            >
                              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                              Approved · Use Template
                            </button>
                          ) : metaStatus === 'PENDING' || metaStatus === 'IN_APPEAL' ? (
                            <button
                              type="button"
                              disabled
                              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg cursor-not-allowed whitespace-nowrap min-h-[36px]"
                            >
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              Waiting for Meta Approval
                            </button>
                          ) : metaStatus === 'REJECTED' ? (
                            <button
                              type="button"
                              onClick={() => {
                                if (onCustomizeForMeta) {
                                  onCustomizeForMeta(tpl, activeLang);
                                } else {
                                  setEditorState({ open: true, mode: 'customize', template: tpl });
                                }
                              }}
                              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer whitespace-nowrap min-h-[36px]"
                            >
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              Rejected · Edit &amp; Resubmit
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isSubmitting}
                              onClick={() => void handleSubmitForApproval(tpl, activeLang)}
                              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#16a34a] rounded-lg hover:bg-[#15803d] cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed whitespace-nowrap min-h-[36px]"
                            >
                              {isSubmitting ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                  Submitting to Meta…
                                </>
                              ) : (
                                <>
                                  <Send className="w-3.5 h-3.5 shrink-0" />
                                  Submit for Approval
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      );
                    })()}
                  </article>
                );
              })}
            </div>
          )}

          {/* Subtle API Separation Footer Note */}
          <div className="pt-2 border-t border-[#e2e8e4] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-[#607068]">
            <span>
              Library presets are submitted to Meta for review before use. Only templates marked
              APPROVED in Verified Templates can be sent.
            </span>
            {onOpenMetaTemplates && (
              <button
                type="button"
                onClick={onOpenMetaTemplates}
                className="font-medium text-[#0b5d44] hover:underline cursor-pointer whitespace-nowrap text-left sm:text-right"
              >
                Open Verified Templates
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Preview Modal */}
      <StudioPreviewModal
        open={Boolean(previewTarget)}
        template={previewTarget}
        metaStatus={previewTarget ? findMetaMatch(previewTarget)?.status : undefined}
        submitting={previewTarget ? submittingId === previewTarget.id : false}
        onClose={() => setPreviewTarget(null)}
        onCustomize={(tpl, selectedLang) => {
          setPreviewTarget(null);
          if (onCustomizeForMeta) {
            onCustomizeForMeta(tpl, selectedLang);
          } else {
            setEditorState({ open: true, mode: 'customize', template: tpl });
          }
        }}
        onDuplicate={handleDuplicate}
        onToggleFavorite={handleToggleFavorite}
        onSubmitForApproval={(tpl, selectedLang) => void handleSubmitForApproval(tpl, selectedLang)}
        onUseTemplate={handleUseFromTemplate}
      />

      {/* Create / Customize Editor Modal */}
      <StudioEditorModal
        open={editorState.open}
        mode={editorState.mode}
        template={editorState.template}
        onClose={() => setEditorState({ open: false, mode: 'create', template: null })}
        onSave={handleSaveEditor}
        onUseTemplate={handleUseFromTemplate}
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete custom template?"
        description={
          deleteTarget
            ? `Permanently remove "${deleteTarget.name}" from My Templates.`
            : ''
        }
        confirmLabel="Delete template"
        destructive
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
