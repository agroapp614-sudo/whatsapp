import type { StudioCategoryId, StudioTemplate } from '../types/studioTemplate';
import { STUDIO_TEMPLATES_PART_1 } from './studioTemplatesPart1';
import { STUDIO_TEMPLATES_PART_2 } from './studioTemplatesPart2';

export const BUILTIN_STUDIO_TEMPLATES: StudioTemplate[] = [
  ...STUDIO_TEMPLATES_PART_1,
  ...STUDIO_TEMPLATES_PART_2,
];

export function templateMatchesCategory(
  template: StudioTemplate,
  categoryId: StudioCategoryId,
): boolean {
  if (categoryId === 'all') return true;
  if (template.category === categoryId) return true;
  return Boolean(template.additionalCategories?.includes(categoryId));
}

export * from './studioTemplatesMeta';
