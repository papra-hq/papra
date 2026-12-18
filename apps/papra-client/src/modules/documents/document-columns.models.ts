import type { CustomPropertyType } from '@/modules/custom-properties/custom-properties.types';
import {
  rawPropertyValueAsOption,
  rawPropertyValueAsOptionArray,
  rawPropertyValueAsRelatedDocumentArray,
  rawPropertyValueAsUserArray,
} from '@/modules/custom-properties/custom-properties.models';
import { buildLocalStorageKey } from '@/modules/shared/signals/persistence/persistence.models';

export const DEFAULT_DOCUMENT_COLUMN_IDS = ['tags', 'documentDate', 'createdAt'] as const;

export function getDocumentColumnsStorageKey({ organizationId }: { organizationId: string }) {
  return buildLocalStorageKey('documents', 'columns', organizationId);
}

export function deserializeDocumentColumnIds(value: string): string[] {
  const parsedValue: unknown = JSON.parse(value);

  if (!Array.isArray(parsedValue) || parsedValue.some((columnId) => typeof columnId !== 'string')) {
    throw new TypeError('Document column IDs must be an array of strings');
  }

  return [...new Set(parsedValue)];
}

export function createDocumentColumnLayout({
  columns,
  selectedColumnIds,
}: {
  columns: { id: string; label: string }[];
  selectedColumnIds: string[];
}) {
  const labels = new Map(columns.map(({ id, label }) => [id, label]));
  const selected = new Set(selectedColumnIds);
  const visibleIds = selectedColumnIds.filter((id) => labels.has(id));
  const hiddenIds = [...labels.keys()].filter((id) => !selected.has(id));
  const orderedIds = [...visibleIds, ...hiddenIds];

  function toggle(columnId: string, checked: boolean) {
    if (checked === selected.has(columnId)) {
      return selectedColumnIds;
    }

    return checked
      ? [...selectedColumnIds, columnId]
      : selectedColumnIds.filter((id) => id !== columnId);
  }

  function move(columnId: string, direction: 'earlier' | 'later') {
    const index = visibleIds.indexOf(columnId);
    const neighbor = visibleIds[index + (direction === 'earlier' ? -1 : 1)];

    if (index === -1 || neighbor === undefined) {
      return;
    }

    // Swap in the saved list so temporarily unavailable properties keep their positions.
    const next = [...selectedColumnIds];
    next[selectedColumnIds.indexOf(columnId)] = neighbor;
    next[selectedColumnIds.indexOf(neighbor)] = columnId;
    return next;
  }

  return {
    labels,
    orderedIds,
    visibleCount: visibleIds.length,
    tableState: {
      columnOrder: ['select', 'name', ...orderedIds, 'actions'],
      columnVisibility: Object.fromEntries(orderedIds.map((id) => [id, selected.has(id)])),
    },
    toggle,
    move,
  };
}

export type DocumentColumnLayout = ReturnType<typeof createDocumentColumnLayout>;

export function getCustomColumnLabels({
  builtInLabels,
  names,
  formatCustom,
}: {
  builtInLabels: string[];
  names: string[];
  formatCustom: (name: string) => string;
}) {
  const reserved = new Set([...builtInLabels, ...names]);
  const labels = new Map<string, string>();

  for (const name of names) {
    if (!builtInLabels.includes(name)) {
      continue;
    }

    const base = formatCustom(name);
    let label = base;
    for (let number = 2; reserved.has(label); number++) {
      label = `${base} ${number}`;
    }
    reserved.add(label);
    labels.set(name, label);
  }

  return labels;
}

export function getCustomPropertyDocumentColumnId({
  propertyDefinitionId,
}: {
  propertyDefinitionId: string;
}) {
  return `customProperty:${propertyDefinitionId}`;
}

function joinNames(names: string[]) {
  return names.length > 0 ? names.join(', ') : null;
}

export function formatDocumentCustomPropertyValue({
  type,
  value,
  formatDate,
  booleanLabels,
}: {
  type: CustomPropertyType;
  value: unknown;
  formatDate: (date: Date, options?: Intl.DateTimeFormatOptions) => string;
  booleanLabels: {
    true: string;
    false: string;
  };
}): string | null {
  if (value === null || value === undefined) {
    return null;
  }

  switch (type) {
    case 'text':
      return typeof value === 'string' && value.length > 0 ? value : null;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? String(value) : null;
    case 'date': {
      if (!(value instanceof Date) && typeof value !== 'string' && typeof value !== 'number') {
        return null;
      }

      const date = value instanceof Date ? value : new Date(value);
      return Number.isNaN(date.getTime()) ? null : formatDate(date, { dateStyle: 'medium' });
    }
    case 'boolean':
      return typeof value === 'boolean' ? (value ? booleanLabels.true : booleanLabels.false) : null;
    case 'select':
      return rawPropertyValueAsOption(value)?.name ?? null;
    case 'multi_select':
      return joinNames(rawPropertyValueAsOptionArray(value).map(({ name }) => name));
    case 'user_relation':
      return joinNames(
        rawPropertyValueAsUserArray(value).map(({ name, email }) => name?.trim() || email),
      );
    case 'document_relation':
      return joinNames(rawPropertyValueAsRelatedDocumentArray(value).map(({ name }) => name));
  }
}
