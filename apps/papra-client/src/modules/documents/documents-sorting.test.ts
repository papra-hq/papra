import type { LocationChange } from '@solidjs/router';
import { createRouter } from '@solidjs/router';
import { createComponent, createRoot } from 'solid-js';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { DOCUMENT_SEARCH_SORT_FIELDS, DOCUMENT_SEARCH_SORT_ORDERS } from './documents.constants';
import { createParamSynchronizedDocumentSorting } from './documents-sorting';

// Solid Router reads browser history at import time, even with an in-memory router.
vi.hoisted(() => {
  vi.stubGlobal('window', { history: { state: {}, length: 1, replaceState: vi.fn() } });
});
vi.unstubAllGlobals();

function setupSorting(url: string) {
  const navigations: LocationChange[] = [];
  let sorting!: ReturnType<typeof createParamSynchronizedDocumentSorting>;

  createRoot((dispose) => {
    onTestFinished(dispose);
    const Router = createRouter({ get: () => url, set: (change) => navigations.push(change) });
    createComponent(Router, {
      root: () => {
        sorting = createParamSynchronizedDocumentSorting();
        return null;
      },
    });
  });

  return { ...sorting, navigations };
}

describe('document sorting', () => {
  test.each(['/documents', '/documents?sortField=unknown&sortOrder=invalid'])(
    'uses the existing defaults for %s',
    (url) => {
      const { getDocumentSorting } = setupSorting(url);
      expect(getDocumentSorting()).to.eql({ sortField: 'documentDate', sortOrder: 'desc' });
    },
  );

  test('falls back from an invalid first field without losing the sort direction', () => {
    const { getDocumentSorting } = setupSorting(
      '/documents?sortField=unknown&sortField=name&sortOrder=asc',
    );

    expect(getDocumentSorting()).to.eql({ sortField: 'documentDate', sortOrder: 'asc' });
  });

  test.each(
    DOCUMENT_SEARCH_SORT_FIELDS.flatMap((sortField) =>
      DOCUMENT_SEARCH_SORT_ORDERS.map((sortOrder) => ({ sortField, sortOrder })),
    ),
  )('uses the first sort values: $sortField $sortOrder', ({ sortField, sortOrder }) => {
    const { getDocumentSorting, navigations } = setupSorting(
      `/documents?sortField=${sortField}&sortField=name&sortOrder=${sortOrder}&sortOrder=desc`,
    );

    expect(getDocumentSorting()).to.eql({ sortField, sortOrder });
    expect(navigations).toHaveLength(0);
  });

  test('sorts by name and restores the default without losing the search or page', async () => {
    const url = '/documents?query=invoice&page=2';
    const { getSorting, setSorting, navigations } = setupSorting(url);

    setSorting(() => [{ id: 'name', desc: false }]);
    const byName = { value: `${url}&sortField=name&sortOrder=asc`, replace: true };
    await expect.poll(() => navigations).toMatchObject([byName]);
    expect(getSorting()).to.eql([{ id: 'name', desc: false }]);

    setSorting(() => []);
    await expect.poll(() => navigations).toMatchObject([byName, { value: url, replace: true }]);
    expect(getSorting()).to.eql([{ id: 'documentDate', desc: true }]);
  });
});
