import { DEFAULT_SAMPLE_DATA } from '../data/studioTemplatesMeta';
import { sanitizeTemplateName } from './templateValidation';
import type { StudioLanguage, StudioTemplate } from '../types/studioTemplate';

export interface MetaReadyTemplatePayload {
  name: string;
  category: 'UTILITY' | 'MARKETING' | 'AUTHENTICATION';
  language: string;
  headerText: string;
  bodyText: string;
  footerText: string;
  sampleVars: string[];
  originalTitle: string;
  languageNote?: string;
}

export function mapStudioLanguageToMetaCode(lang: StudioLanguage): {
  code: string;
  note?: string;
} {
  switch (lang) {
    case 'ur':
      return { code: 'ur' };
    case 'ar':
      return { code: 'ar' };
    case 'roman_ur':
      return {
        code: 'en',
        note: 'Roman Urdu uses Latin script, so it is mapped to Meta language code "en".',
      };
    case 'en':
    default:
      return { code: 'en_US' };
  }
}

/**
 * Converts a StudioTemplate (named placeholders like {{customer_name}})
 * into a Meta Graph API–compatible template payload with sequential {{1}}, {{2}}
 * positional placeholders and realistic review examples.
 */
export function studioTemplateToMetaPayload(
  template: StudioTemplate,
  preferredLang?: StudioLanguage,
): MetaReadyTemplatePayload {
  const lang: StudioLanguage =
    preferredLang && template.variants[preferredLang]
      ? preferredLang
      : template.language && template.variants[template.language]
        ? template.language
        : template.variants.en
          ? 'en'
          : (Object.keys(template.variants)[0] as StudioLanguage) || 'en';

  const variant =
    template.variants[lang] ||
    template.variants.en ||
    Object.values(template.variants)[0] || { body: '' };

  const sampleLookup: Record<string, string> = {
    ...DEFAULT_SAMPLE_DATA,
    ...(template.sampleData || {}),
  };

  // Sanitize name to Meta-compliant lowercase snake_case
  const rawName = template.slug || template.name || 'custom_template';
  const cleanedName = sanitizeTemplateName(rawName.replace(/-/g, '_'))
    .replace(/^_+|_+$/g, '')
    .slice(0, 512);
  const name = cleanedName || 'crm_template';

  // Header: single line, max 60 chars, strip variables
  const headerText = (variant.headerText || '')
    .replace(/\{\{[a-z0-9_]+\}\}/gi, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, 60);

  // Footer: single line, max 60 chars, strip variables (Meta forbids variables in footer)
  const footerText = (variant.footer || '')
    .replace(/\{\{[a-z0-9_]+\}\}/gi, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, 60);

  // Body: convert named placeholders {{customer_name}} -> {{1}}, {{2}}, ...
  const keyToIndex = new Map<string, number>();
  const sampleVars: string[] = [];

  let bodyText = (variant.body || '')
    .replace(/\t/g, ' ')
    .replace(/ {4,}/g, '   ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  bodyText = bodyText.replace(/\{\{([a-z0-9_]+)\}\}/gi, (match, rawKey: string) => {
    const key = rawKey.trim();
    // Preserve already-numeric placeholders while tracking their sample value
    if (/^\d+$/.test(key)) {
      const idx = Number(key);
      if (idx > 0 && !sampleVars[idx - 1]) {
        sampleVars[idx - 1] = sampleLookup[key] || `Sample ${idx}`;
      }
      return match;
    }
    const existing = keyToIndex.get(key);
    if (existing !== undefined) {
      return `{{${existing}}}`;
    }
    const nextIndex = keyToIndex.size + 1;
    keyToIndex.set(key, nextIndex);
    sampleVars[nextIndex - 1] =
      (sampleLookup[key] && sampleLookup[key].trim()) ||
      key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    return `{{${nextIndex}}}`;
  });

  // Avoid bare trailing variable rejected by Meta
  if (/\{\{\d+\}\}$/.test(bodyText)) {
    bodyText = `${bodyText}.`;
  }
  // Avoid bare leading variable rejected by Meta
  if (/^\{\{\d+\}\}/.test(bodyText)) {
    bodyText = `Hi, ${bodyText}`;
  }
  bodyText = bodyText.slice(0, 1024);

  // Fill any sparse indices if numeric placeholders appeared out of order
  for (let i = 0; i < sampleVars.length; i++) {
    if (!sampleVars[i]) {
      sampleVars[i] = `Sample ${i + 1}`;
    }
  }

  const mappedLang = mapStudioLanguageToMetaCode(lang);
  const category =
    template.apiClassification === 'UTILITY' ||
    template.apiClassification === 'AUTHENTICATION'
      ? template.apiClassification
      : 'MARKETING';

  return {
    name,
    category,
    language: mappedLang.code,
    headerText,
    bodyText,
    footerText,
    sampleVars,
    originalTitle: template.name,
    languageNote: mappedLang.note,
  };
}
