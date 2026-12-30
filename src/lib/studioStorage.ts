import { BUILTIN_STUDIO_TEMPLATES, extractStudioVariables } from '../data/studioTemplates';
import type { StudioLanguage, StudioTemplate } from '../types/studioTemplate';

const STORAGE_KEY_USER = 'wa_crm_studio_user_templates_v1';
const STORAGE_KEY_META = 'wa_crm_studio_builtin_meta_v1';

interface BuiltinOverlay {
  isFavorite?: boolean;
  usageCount?: number;
  lastUsedAt?: string;
  isArchived?: boolean;
}

type BuiltinMetaMap = Record<string, BuiltinOverlay>;

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadStudioTemplates(): StudioTemplate[] {
  const overlays = safeReadJson<BuiltinMetaMap>(STORAGE_KEY_META, {});
  const userTemplates = safeReadJson<StudioTemplate[]>(STORAGE_KEY_USER, []);

  const mergedBuiltins: StudioTemplate[] = BUILTIN_STUDIO_TEMPLATES.map((tpl) => {
    const meta = overlays[tpl.id];
    if (!meta) return tpl;
    return {
      ...tpl,
      isFavorite: meta.isFavorite ?? tpl.isFavorite,
      usageCount: meta.usageCount ?? tpl.usageCount,
      lastUsedAt: meta.lastUsedAt ?? tpl.lastUsedAt,
      isArchived: meta.isArchived ?? tpl.isArchived,
    };
  });

  const cleanUsers = Array.isArray(userTemplates)
    ? userTemplates.filter((t) => t && typeof t.id === 'string' && typeof t.name === 'string')
    : [];

  return [...cleanUsers, ...mergedBuiltins];
}

function persistUserTemplates(templates: StudioTemplate[]): void {
  const userOnly = templates.filter((t) => t.source === 'user');
  safeWriteJson(STORAGE_KEY_USER, userOnly);
}

function persistBuiltinOverlay(id: string, patch: BuiltinOverlay): void {
  const overlays = safeReadJson<BuiltinMetaMap>(STORAGE_KEY_META, {});
  overlays[id] = { ...(overlays[id] || {}), ...patch };
  safeWriteJson(STORAGE_KEY_META, overlays);
}

export function toggleStudioFavorite(
  templates: StudioTemplate[],
  id: string,
): StudioTemplate[] {
  const next = templates.map((t) => {
    if (t.id !== id) return t;
    const isFavorite = !t.isFavorite;
    if (t.source === 'builtin') {
      persistBuiltinOverlay(id, { isFavorite });
    }
    return { ...t, isFavorite };
  });
  persistUserTemplates(next);
  return next;
}

export function recordStudioTemplateUsage(
  templates: StudioTemplate[],
  id: string,
): StudioTemplate[] {
  const now = new Date().toISOString();
  const next = templates.map((t) => {
    if (t.id !== id) return t;
    const usageCount = (t.usageCount || 0) + 1;
    if (t.source === 'builtin') {
      persistBuiltinOverlay(id, { usageCount, lastUsedAt: now });
    }
    return { ...t, usageCount, lastUsedAt: now };
  });
  persistUserTemplates(next);
  return next;
}

export function saveUserStudioTemplate(
  templates: StudioTemplate[],
  draft: StudioTemplate,
): StudioTemplate[] {
  const now = new Date().toISOString();
  const enBody = draft.variants.en?.body || draft.variants[draft.language]?.body || '';
  const enHeader =
    draft.variants.en?.headerText || draft.variants[draft.language]?.headerText || '';
  const variables = extractStudioVariables(`${enHeader} ${enBody}`);

  const normalized: StudioTemplate = {
    ...draft,
    slug: draft.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'custom-template',
    variables,
    source: 'user',
    updatedAt: now,
  };

  const exists = templates.some((t) => t.id === normalized.id && t.source === 'user');
  const next = exists
    ? templates.map((t) => (t.id === normalized.id ? normalized : t))
    : [normalized, ...templates];

  persistUserTemplates(next);
  return next;
}

export function duplicateStudioTemplate(
  templates: StudioTemplate[],
  source: StudioTemplate,
): { templates: StudioTemplate[]; created: StudioTemplate } {
  const now = new Date().toISOString();
  const created: StudioTemplate = {
    ...source,
    id: `tpl_user_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    number: undefined,
    name: `${source.name} (Copy)`,
    slug: `${source.slug}-copy`,
    source: 'user',
    isDraft: true,
    isArchived: false,
    usageCount: 0,
    lastUsedAt: undefined,
    isFavorite: false,
    apiStatus: 'draft',
    whatsappTemplateId: undefined,
    apiRejectionReason: undefined,
    createdAt: now,
    updatedAt: now,
    variants: JSON.parse(JSON.stringify(source.variants)),
    buttons: JSON.parse(JSON.stringify(source.buttons)),
    sampleData: { ...source.sampleData },
    tags: [...source.tags],
  };

  const next = [created, ...templates];
  persistUserTemplates(next);
  return { templates: next, created };
}

export function toggleArchiveStudioTemplate(
  templates: StudioTemplate[],
  id: string,
): StudioTemplate[] {
  const next = templates.map((t) => {
    if (t.id !== id) return t;
    const isArchived = !t.isArchived;
    if (t.source === 'builtin') {
      persistBuiltinOverlay(id, { isArchived });
    }
    return { ...t, isArchived };
  });
  persistUserTemplates(next);
  return next;
}

export function deleteUserStudioTemplate(
  templates: StudioTemplate[],
  id: string,
): StudioTemplate[] {
  const next = templates.filter((t) => !(t.id === id && t.source === 'user'));
  persistUserTemplates(next);
  return next;
}

export function parseImportedStudioTemplates(
  rawText: string,
  fileName: string,
): { templates: StudioTemplate[]; error?: string } {
  const lower = fileName.toLowerCase();
  const now = new Date().toISOString();

  if (lower.endsWith('.json')) {
    try {
      const parsed = JSON.parse(rawText);
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.templates) ? parsed.templates : [parsed];
      const valid: StudioTemplate[] = [];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const name = String(item.name || '').trim();
        const body = String(item.body || item.variants?.en?.body || '').trim();
        if (!name || !body) continue;
        const lang = (['en', 'roman_ur', 'ur', 'ar'].includes(item.language)
          ? item.language
          : 'en') as StudioLanguage;
        const variables = extractStudioVariables(body);
        valid.push({
          id: `tpl_imp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          name,
          slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''),
          category: item.category || 'sales_lead_gen',
          subcategory: String(item.subcategory || 'Imported'),
          description: String(item.description || 'Imported message template.'),
          defaultLanguage: lang,
          language: lang,
          variants: item.variants && typeof item.variants === 'object'
            ? item.variants
            : {
                [lang]: {
                  headerText: item.headerText ? String(item.headerText) : undefined,
                  body,
                  footer: item.footer ? String(item.footer) : undefined,
                },
              },
          messageType: item.messageType || 'text_only',
          headerType: item.headerText ? 'text' : 'none',
          mediaFormat: item.mediaFormat || 'Text Only',
          designStyle: item.designStyle || 'minimalist',
          visualVariant: item.visualVariant || 'minimal_bubble',
          mediaAssetKey: 'none',
          variables,
          sampleData: item.sampleData && typeof item.sampleData === 'object' ? item.sampleData : {},
          buttons: Array.isArray(item.buttons) ? item.buttons.slice(0, 3) : [],
          tags: Array.isArray(item.tags) ? item.tags.slice(0, 6) : ['imported'],
          isFavorite: false,
          usageCount: 0,
          createdAt: now,
          updatedAt: now,
          source: 'user',
          isDraft: true,
          apiClassification: item.apiClassification || 'MARKETING',
          apiStatus: 'draft',
        });
      }
      if (valid.length === 0) {
        return { templates: [], error: 'No valid templates found in JSON file. Include "name" and "body".' };
      }
      return { templates: valid };
    } catch {
      return { templates: [], error: 'Invalid JSON file format.' };
    }
  }

  return { templates: [], error: 'Please upload a .json template export file.' };
}

export function exportStudioTemplatesJson(templates: StudioTemplate[]): void {
  const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), templates }, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'whatsapp-template-studio-export.json';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
