export interface TemplateValidationResult {
  valid: boolean;
  warnings: string[];
  errors: string[];
  detectedVars: number[];
}

export function sanitizeTemplateName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .replace(/_+/g, '_');
}

export function detectTemplateVarNumbers(text: string): number[] {
  const matches = text.match(/\{\{(\d+)\}\}/g) || [];
  return Array.from(new Set(matches.map((m) => Number(m.replace(/\D/g, '')))))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
}

/**
 * Checks template fields against Meta WhatsApp Cloud API submission rules.
 * Returns blocking errors and advisory warnings for the live preview pane.
 */
export function validateMetaTemplateInput(input: {
  name: string;
  headerText?: string;
  bodyText: string;
  footerText?: string;
  sampleVars?: Record<number, string> | string[];
}): TemplateValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const name = sanitizeTemplateName(input.name).replace(/^_+|_+$/g, '');
  const header = (input.headerText || '').trim();
  const body = input.bodyText || '';
  const bodyTrimmed = body.trim();
  const footer = (input.footerText || '').trim();
  const detectedVars = detectTemplateVarNumbers(body);

  // Name checks
  if (!name) {
    errors.push('Template name is required.');
  } else if (!/^[a-z0-9_]{1,512}$/.test(name)) {
    errors.push('Template name may only contain lowercase letters, numbers, and underscores.');
  } else if (input.name.trim() !== name) {
    warnings.push(`Name will be sanitized to "${name}" when submitted.`);
  }

  // Header checks
  if (header.length > 60) {
    errors.push('Header text cannot exceed 60 characters.');
  }
  if (/\{\{/.test(header) || /\}\}/.test(header)) {
    warnings.push('Avoid variables in the plain-text header unless configured in Meta Manager.');
  }
  if (/[\r\n]/.test(header)) {
    errors.push('Header text must be a single line (no line breaks).');
  }

  // Footer checks
  if (footer.length > 60) {
    errors.push('Footer text cannot exceed 60 characters.');
  }
  if (/\{\{|\}\}/.test(footer)) {
    errors.push('Meta does not allow variables in footer text.');
  }
  if (/[\r\n]/.test(footer)) {
    errors.push('Footer text must be a single line.');
  }

  // Body checks
  if (!bodyTrimmed) {
    errors.push('Body text is required.');
  } else {
    if (body.length > 1024) {
      errors.push('Body text cannot exceed 1024 characters.');
    }

    // Leading / trailing variable rules
    if (/^\{\{\d+\}\}/.test(bodyTrimmed)) {
      warnings.push('Meta rejects templates that start directly with a variable (e.g. {{1}}). Add introductory words before it.');
    }
    if (/\{\{\d+\}\}$/.test(bodyTrimmed)) {
      warnings.push('Meta rejects templates that end directly with a variable (e.g. {{1}}). Add words or punctuation after it.');
    }

    // Adjacent variables
    if (/\{\{\d+\}\}\s*\{\{\d+\}\}/.test(body)) {
      warnings.push('Adjacent variables (like {{1}} {{2}}) are often rejected by Meta. Separate them with words.');
    }

    // Consecutive blank lines or >2 newlines
    if (/\r?\n\s*\r?\n\s*\r?\n/.test(body) || /\n{3,}/.test(body)) {
      warnings.push('Avoid 3+ consecutive newlines — Meta requires clean spacing.');
    }

    // Consecutive spaces / tabs
    if (/\t/.test(body)) {
      warnings.push('Tab characters are not allowed by Meta — use regular spaces instead.');
    }
    if (/ {4,}/.test(body)) {
      warnings.push('Meta rejects templates with 4 or more consecutive spaces.');
    }

    // Malformed braces (single { or } or non-numeric {{foo}})
    const strippedValid = body.replace(/\{\{\d+\}\}/g, '');
    if (/[{}]/.test(strippedValid)) {
      warnings.push('Detected malformed or non-numeric curly braces. Use numeric placeholders like {{1}}, {{2}}.');
    }

    // Non-sequential variables
    if (detectedVars.length > 0) {
      const expected = detectedVars.map((_, i) => i + 1);
      const isSequential = expected.every((num, idx) => detectedVars[idx] === num);
      if (!isSequential) {
        warnings.push(`Variables should be sequential starting from {{1}} (found: ${detectedVars.map((n) => `{{${n}}}`).join(', ')}).`);
      }

      // Check sample values
      const sampleMap: Record<number, string> = {};
      if (Array.isArray(input.sampleVars)) {
        detectedVars.forEach((varNum, pos) => {
          sampleMap[varNum] = (input.sampleVars as string[])[pos] || '';
        });
      } else if (input.sampleVars) {
        Object.assign(sampleMap, input.sampleVars);
      }

      const missing = detectedVars.filter((n) => !(sampleMap[n] || '').trim());
      if (missing.length > 0) {
        errors.push(
          `Provide sample values for ${missing.map((n) => `{{${n}}}`).join(', ')} (required by Meta for review).`,
        );
      }
    }
  }

  return {
    valid: errors.length === 0,
    warnings,
    errors,
    detectedVars,
  };
}
