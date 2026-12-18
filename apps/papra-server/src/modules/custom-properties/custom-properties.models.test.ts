import { describe, expect, test } from 'vitest';
import {
  aggregateDocumentCustomPropertyValues,
  buildCustomPropertiesArray,
} from './custom-properties.models';

const baseValue = { userId: null, relatedDocumentId: null } as const;
const baseRow = { relatedUser: null, relatedDocument: null } as const;

describe('custom-properties models', () => {
  const nameRow = {
    ...baseRow,
    definition: { id: 'cpd_a', name: 'Name', key: 'name', type: 'text' },
    option: null,
    value: {
      ...baseValue,
      id: 'v1',
      propertyDefinitionId: 'cpd_a',
      textValue: 'hello',
      numberValue: null,
      dateValue: null,
      booleanValue: null,
      selectOptionId: null,
    },
  };
  const amountRow = {
    ...baseRow,
    definition: { id: 'cpd_b', name: 'Amount', key: 'amount', type: 'number' },
    option: null,
    value: {
      ...baseValue,
      id: 'v2',
      propertyDefinitionId: 'cpd_b',
      textValue: null,
      numberValue: 42,
      dateValue: null,
      booleanValue: null,
      selectOptionId: null,
    },
  };

  describe('aggregateDocumentCustomPropertyValues', () => {
    test('aggregates scalar property values', () => {
      const result = aggregateDocumentCustomPropertyValues({
        rawValues: [nameRow, amountRow],
      });

      expect(result).to.eql([
        { propertyDefinitionId: 'cpd_a', key: 'name', name: 'Name', type: 'text', value: 'hello' },
        { propertyDefinitionId: 'cpd_b', key: 'amount', name: 'Amount', type: 'number', value: 42 },
      ]);
    });

    test('aggregates select property values', () => {
      const result = aggregateDocumentCustomPropertyValues({
        rawValues: [
          {
            value: {
              id: 'v1',
              propertyDefinitionId: 'cpd_a',
              textValue: null,
              numberValue: null,
              dateValue: null,
              booleanValue: null,
              selectOptionId: 'cpso_x',
              ...baseValue,
            },
            definition: { id: 'cpd_a', name: 'Category', key: 'category', type: 'select' },
            option: { id: 'cpso_x', name: 'Finance' },
            ...baseRow,
          },
        ],
      });

      expect(result).to.eql([
        {
          propertyDefinitionId: 'cpd_a',
          key: 'category',
          name: 'Category',
          type: 'select',
          value: { optionId: 'cpso_x', name: 'Finance' },
        },
      ]);
    });

    test('aggregates multi-select property values into arrays', () => {
      const result = aggregateDocumentCustomPropertyValues({
        rawValues: [
          {
            value: {
              id: 'v1',
              propertyDefinitionId: 'cpd_a',
              textValue: null,
              numberValue: null,
              dateValue: null,
              booleanValue: null,
              selectOptionId: 'cpso_1',
              ...baseValue,
            },
            definition: { id: 'cpd_a', name: 'Labels', key: 'labels', type: 'multi_select' },
            option: { id: 'cpso_1', name: 'Urgent' },
            ...baseRow,
          },
          {
            value: {
              id: 'v2',
              propertyDefinitionId: 'cpd_a',
              textValue: null,
              numberValue: null,
              dateValue: null,
              booleanValue: null,
              selectOptionId: 'cpso_2',
              ...baseValue,
            },
            definition: { id: 'cpd_a', name: 'Labels', key: 'labels', type: 'multi_select' },
            option: { id: 'cpso_2', name: 'Review' },
            ...baseRow,
          },
        ],
      });

      expect(result).to.eql([
        {
          propertyDefinitionId: 'cpd_a',
          key: 'labels',
          name: 'Labels',
          type: 'multi_select',
          value: [
            { optionId: 'cpso_1', name: 'Urgent' },
            { optionId: 'cpso_2', name: 'Review' },
          ],
        },
      ]);
    });

    test('returns an empty array for no values', () => {
      expect(aggregateDocumentCustomPropertyValues({ rawValues: [] })).to.eql([]);
    });
  });

  describe('buildCustomPropertiesArray', () => {
    test.each([
      { scenario: 'all values', rawValues: [nameRow, amountRow], name: 'hello', amount: 42 },
      { scenario: 'one missing value', rawValues: [nameRow], name: 'hello', amount: null },
      { scenario: 'no values', rawValues: [], name: null, amount: null },
    ])('returns every definition with $scenario', ({ rawValues, name, amount }) => {
      const result = buildCustomPropertiesArray({
        propertyDefinitions: [
          { ...nameRow.definition, displayOrder: 0 },
          { ...amountRow.definition, displayOrder: 1 },
        ],
        rawValues,
      });

      expect(result).to.eql([
        {
          propertyDefinitionId: 'cpd_a',
          key: 'name',
          name: 'Name',
          type: 'text',
          displayOrder: 0,
          value: name,
        },
        {
          propertyDefinitionId: 'cpd_b',
          key: 'amount',
          name: 'Amount',
          type: 'number',
          displayOrder: 1,
          value: amount,
        },
      ]);
    });

    test('joins values by definition ID even if names and keys have changed', () => {
      const result = buildCustomPropertiesArray({
        propertyDefinitions: [
          { id: 'cpd_a', key: 'reference', name: 'Reference', type: 'text', displayOrder: 0 },
        ],
        rawValues: [
          {
            ...nameRow,
            value: { ...nameRow.value, textValue: 'INV-001' },
            definition: { id: 'cpd_a', name: 'Invoice Number', key: 'invoicenumber', type: 'text' },
          },
        ],
      });

      expect(result).to.eql([
        {
          propertyDefinitionId: 'cpd_a',
          key: 'reference',
          name: 'Reference',
          type: 'text',
          displayOrder: 0,
          value: 'INV-001',
        },
      ]);
    });

    test('returns an empty array when there are no definitions', () => {
      expect(buildCustomPropertiesArray({ propertyDefinitions: [], rawValues: [] })).to.eql([]);
    });
  });
});
