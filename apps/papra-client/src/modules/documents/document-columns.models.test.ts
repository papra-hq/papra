import type { CustomPropertyType } from '@/modules/custom-properties/custom-properties.types';
import { createTable, getCoreRowModel } from '@tanstack/solid-table';
import { describe, expect, test } from 'vitest';
import { indexCustomPropertyValues } from '@/modules/custom-properties/custom-properties.models';
import {
  createDocumentColumnLayout,
  deserializeDocumentColumnIds,
  formatDocumentCustomPropertyValue,
  getCustomColumnLabels,
  getCustomPropertyDocumentColumnId,
  getDocumentColumnsStorageKey,
} from './document-columns.models';

describe('document columns models', () => {
  describe('column preferences', () => {
    const columns = [
      { id: 'tags', label: 'Tags' },
      { id: 'documentDate', label: 'Date' },
      { id: 'createdAt', label: 'Created' },
    ];

    test('uses an organization-specific local storage key', () => {
      expect(getDocumentColumnsStorageKey({ organizationId: 'organization-a' })).to.eql(
        'papra:documents:columns:organization-a',
      );
    });

    test('deserializes unique string IDs and rejects invalid preferences', () => {
      expect(deserializeDocumentColumnIds('["tags","customProperty:property-a","tags"]')).to.eql([
        'tags',
        'customProperty:property-a',
      ]);
      expect(deserializeDocumentColumnIds('[]')).to.eql([]);
      expect(() => deserializeDocumentColumnIds('{}')).toThrow(TypeError);
      expect(() => deserializeDocumentColumnIds('["tags",42]')).toThrow(TypeError);
    });

    test('keeps picker, headers and cells aligned as properties load or disappear', () => {
      const selectedColumnIds = ['createdAt', 'customProperty:a', 'tags'];
      const withProperties = [
        ...columns,
        { id: 'customProperty:b', label: 'Amount' },
        { id: 'customProperty:a', label: 'Status' },
      ];
      const table = createTable({
        data: [{}],
        columns: [],
        getCoreRowModel: getCoreRowModel(),
        state: { columnPinning: { left: [], right: [] } },
        onStateChange: () => {},
        renderFallbackValue: null,
      });

      function checkLayout(available: typeof columns, selected: string[], visible: string[]) {
        const layout = createDocumentColumnLayout({
          columns: available,
          selectedColumnIds: selected,
        });
        const ids = available.map(({ id }) => id);
        table.setOptions((options) => ({
          ...options,
          columns: ['select', 'name', ...ids, 'actions'].map((id) => ({ id })),
          state: { ...options.state, ...layout.tableState },
        }));
        const expected = ['select', 'name', ...visible, 'actions'];
        expect(layout.visibleCount).toBe(visible.length);
        expect(layout.orderedIds).to.eql([
          ...visible,
          ...ids.filter((id) => !visible.includes(id)),
        ]);
        expect(table.getHeaderGroups()[0].headers.map(({ id }) => id)).to.eql(expected);
        expect(
          table
            .getRowModel()
            .rows[0].getVisibleCells()
            .map(({ column }) => column.id),
        ).to.eql(expected);
      }

      checkLayout(columns, selectedColumnIds, ['createdAt', 'tags']);
      checkLayout(withProperties, selectedColumnIds, ['createdAt', 'customProperty:a', 'tags']);
      checkLayout(columns, selectedColumnIds, ['createdAt', 'tags']);
      checkLayout(withProperties, [], []);
      checkLayout([], selectedColumnIds, []);
    });

    test('preserves unavailable selections when hiding and appending columns', () => {
      const selectedColumnIds = ['tags', 'customProperty:a', 'createdAt'];
      const layout = createDocumentColumnLayout({ columns, selectedColumnIds });
      const withoutTags = layout.toggle('tags', false);
      expect(withoutTags).to.eql(['customProperty:a', 'createdAt']);
      const next = createDocumentColumnLayout({ columns, selectedColumnIds: withoutTags });
      expect(next.toggle('documentDate', true)).to.eql([
        'customProperty:a',
        'createdAt',
        'documentDate',
      ]);
    });

    test('moves only visible neighbors, leaving unavailable IDs in place', () => {
      const selectedColumnIds = ['tags', 'customProperty:a', 'createdAt'];
      const layout = createDocumentColumnLayout({ columns, selectedColumnIds });
      const swapped = ['createdAt', 'customProperty:a', 'tags'];
      expect(layout.move('createdAt', 'earlier')).to.eql(swapped);
      expect(layout.move('tags', 'later')).to.eql(swapped);
      expect(layout.move('tags', 'earlier')).toBeUndefined();
      expect(layout.move('createdAt', 'later')).toBeUndefined();
      expect(selectedColumnIds).to.eql(['tags', 'customProperty:a', 'createdAt']);
    });

    test('reserves existing custom names before qualifying conflicting column labels', () => {
      const names = ['Date', 'Date (custom)', 'Date (custom) 2', 'Tags', 'Amount'];
      const labels = getCustomColumnLabels({
        builtInLabels: ['Date', 'Tags'],
        names,
        formatCustom: (name) => `${name} (custom)`,
      });

      expect(names.map((name) => labels.get(name) ?? name)).to.eql([
        'Date (custom) 3',
        'Date (custom)',
        'Date (custom) 2',
        'Tags (custom)',
        'Amount',
      ]);
    });

    test('names custom property column IDs without colliding with built-in columns', () => {
      expect(getCustomPropertyDocumentColumnId({ propertyDefinitionId: 'property-a' })).to.eql(
        'customProperty:property-a',
      );
    });
  });

  describe('custom property values', () => {
    const formatOptions = {
      formatDate: (date: Date) => date.toISOString().slice(0, 10),
      booleanLabels: { true: 'Yes', false: 'No' },
    };
    const formatValue = (type: CustomPropertyType, value: unknown) =>
      formatDocumentCustomPropertyValue({ type, value, ...formatOptions });

    test('matches values by stable ID when cached definitions have an old key', () => {
      const customProperties = [
        { propertyDefinitionId: 'property-2', key: 'old-reference', value: 'Wrong property' },
        { propertyDefinitionId: 'property-1', key: 'new-reference', value: 'INV-001' },
      ];

      const values = indexCustomPropertyValues(customProperties);
      expect(values.get('property-1')).toBe('INV-001');
      expect(indexCustomPropertyValues(customProperties.slice(0, 1)).has('property-1')).toBe(false);
    });

    test('formats scalar values', () => {
      expect(formatValue('text', 'Invoice')).to.eql('Invoice');
      expect(formatValue('number', 42.5)).to.eql('42.5');
      expect(formatValue('number', 0)).to.eql('0');
      expect(formatValue('date', '2026-09-06T00:00:00.000Z')).to.eql('2026-09-06');
      expect(formatValue('boolean', true)).to.eql('Yes');
      expect(formatValue('boolean', false)).to.eql('No');
    });

    test('formats select and relation values', () => {
      expect(formatValue('select', { optionId: 'option-1', name: 'Approved' })).to.eql('Approved');
      expect(
        formatValue('multi_select', [
          { optionId: 'option-1', name: 'Finance' },
          { optionId: 'option-2', name: 'Legal' },
        ]),
      ).to.eql('Finance, Legal');
      expect(
        formatValue('user_relation', [
          { userId: 'user-1', name: 'Ada Lovelace', email: 'ada@example.com' },
          { userId: 'user-2', name: null, email: 'grace@example.com' },
        ]),
      ).to.eql('Ada Lovelace, grace@example.com');
      expect(
        formatValue('document_relation', [
          { documentId: 'document-1', name: 'Contract.pdf' },
          { documentId: 'document-2', name: 'Invoice.pdf' },
        ]),
      ).to.eql('Contract.pdf, Invoice.pdf');
    });

    test('returns null for empty or invalid values', () => {
      expect(formatValue('text', '')).to.eql(null);
      expect(formatValue('date', 'not-a-date')).to.eql(null);
      expect(formatValue('multi_select', [])).to.eql(null);
      expect(formatValue('number', null)).to.eql(null);
      expect(formatValue('text', undefined)).toBeNull();
    });
  });
});
