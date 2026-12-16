import { createRoot, createSignal } from 'solid-js';
import { describe, expect, onTestFinished, test } from 'vitest';
import { createTestStorage } from '@/modules/shared/signals/persistence/persistence.test-utils';
import {
  DEFAULT_DOCUMENT_COLUMN_IDS,
  getDocumentColumnsStorageKey,
} from './document-columns.models';
import { createDocumentColumnPreferences } from './document-columns.preferences';

function setupPreferences({
  organizationId = 'organization-a',
  storage = createTestStorage(),
} = {}) {
  return createRoot((dispose) => {
    onTestFinished(dispose);
    const [getOrganizationId, setOrganizationId] = createSignal(organizationId);
    const [getColumnIds, setColumnIds] = createDocumentColumnPreferences({
      getOrganizationId,
      storage,
    });
    return { getColumnIds, setColumnIds, setOrganizationId, storage };
  });
}

describe('document column preferences', () => {
  test('uses the built-in defaults without writing them to storage', () => {
    const { getColumnIds, storage } = setupPreferences();

    expect(getColumnIds()).to.eql(DEFAULT_DOCUMENT_COLUMN_IDS);
    expect(storage.getStorage()).to.eql({});
  });

  test('restores saved column order and preserves an explicitly empty selection', () => {
    const { setColumnIds, storage } = setupPreferences();

    setColumnIds(['createdAt', 'customProperty:property-a', 'tags']);
    expect(setupPreferences({ storage }).getColumnIds()).to.eql([
      'createdAt',
      'customProperty:property-a',
      'tags',
    ]);

    setColumnIds([]);
    expect(setupPreferences({ storage }).getColumnIds()).to.eql([]);
  });

  test('keeps preferences isolated when separate tabs update different organizations', () => {
    const tabA = setupPreferences();
    const tabB = setupPreferences({ organizationId: 'organization-b', storage: tabA.storage });

    tabA.setColumnIds(['tags']);
    tabB.setColumnIds(['createdAt']);

    expect(tabA.storage.getStorage()).to.eql({
      [getDocumentColumnsStorageKey({ organizationId: 'organization-a' })]: '["tags"]',
      [getDocumentColumnsStorageKey({ organizationId: 'organization-b' })]: '["createdAt"]',
    });
    expect(setupPreferences({ storage: tabA.storage }).getColumnIds()).to.eql(['tags']);
  });

  test('switches storage when navigating between organizations', () => {
    const { getColumnIds, setColumnIds, setOrganizationId } = setupPreferences();

    setColumnIds(['tags']);
    setOrganizationId('organization-b');
    expect(getColumnIds()).to.eql(DEFAULT_DOCUMENT_COLUMN_IDS);
    setColumnIds(['createdAt']);

    setOrganizationId('organization-a');
    expect(getColumnIds()).to.eql(['tags']);
    expect(setColumnIds((columnIds) => ['documentDate', ...columnIds])).to.eql([
      'documentDate',
      'tags',
    ]);
    setOrganizationId('organization-b');
    expect(getColumnIds()).to.eql(['createdAt']);
    setOrganizationId('organization-a');
    expect(getColumnIds()).to.eql(['documentDate', 'tags']);
  });

  test('restores changes saved in another tab while an organization was inactive', () => {
    const tab = setupPreferences();
    tab.setColumnIds(['tags']);
    tab.setOrganizationId('organization-b');
    tab.setColumnIds(['createdAt']);

    setupPreferences({ storage: tab.storage }).setColumnIds([]);
    tab.setOrganizationId('organization-a');

    expect(tab.getColumnIds()).to.eql([]);
  });

  test.each(['not-json', '{}', '["tags",42]'])(
    'uses defaults for invalid stored preferences: %s',
    (storedValue) => {
      const storage = createTestStorage({
        [getDocumentColumnsStorageKey({ organizationId: 'organization-a' })]: storedValue,
      });

      expect(setupPreferences({ storage }).getColumnIds()).to.eql(DEFAULT_DOCUMENT_COLUMN_IDS);
    },
  );
});
