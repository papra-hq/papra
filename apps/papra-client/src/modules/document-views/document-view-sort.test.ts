import { QueryObserver } from '@tanstack/solid-query';
import { describe, expect, it, vi } from 'vitest';
import { queryClient } from '@/modules/shared/query/query-client';
import { updateDocumentViewSortAndCache } from './document-view-sort';
import { updateDocumentViewSort } from './document-views.services';

vi.mock('./document-views.services', () => ({ updateDocumentViewSort: vi.fn() }));

describe('updateDocumentViewSortAndCache', () => {
  it('preserves newer view edits when a delayed sort response arrives', async () => {
    const queryKey = ['organizations', 'org_1', 'document-views', 'view_1'];
    const oldView = { query: 'old query', name: 'Old name', sortField: 'name', sortOrder: 'asc' };
    let resolvePatch!: (value: Awaited<ReturnType<typeof updateDocumentViewSort>>) => void;
    vi.mocked(updateDocumentViewSort).mockReturnValueOnce(
      new Promise((resolve) => {
        resolvePatch = resolve;
      }),
    );

    try {
      queryClient.setQueryData(queryKey, { documentView: oldView });
      const saving = updateDocumentViewSortAndCache({
        organizationId: 'org_1',
        documentViewId: 'view_1',
        sortField: 'createdAt',
        sortOrder: 'desc',
      });
      queryClient.setQueryData(queryKey, {
        documentView: { ...oldView, query: 'new query', name: 'New name' },
      });
      resolvePatch({
        documentView: { ...oldView, sortField: 'createdAt', sortOrder: 'desc' },
      } as Awaited<ReturnType<typeof updateDocumentViewSort>>);
      await saving;
      expect(queryClient.getQueryData(queryKey)).toEqual({
        documentView: {
          ...oldView,
          query: 'new query',
          name: 'New name',
          sortField: 'createdAt',
          sortOrder: 'desc',
        },
      });
    } finally {
      queryClient.removeQueries({ queryKey });
    }
  });

  it('caches the response when the view is not cached', async () => {
    const queryKey = ['organizations', 'org_1', 'document-views', 'view_1'];
    const result = { documentView: { query: 'query', sortField: 'name', sortOrder: 'asc' } };
    vi.mocked(updateDocumentViewSort).mockResolvedValueOnce(
      result as Awaited<ReturnType<typeof updateDocumentViewSort>>,
    );
    try {
      await updateDocumentViewSortAndCache({
        organizationId: 'org_1',
        documentViewId: 'view_1',
        sortField: 'name',
        sortOrder: 'asc',
      });
      expect(queryClient.getQueryData(queryKey)).toEqual(result);
    } finally {
      queryClient.removeQueries({ queryKey });
    }
  });

  it('keeps the saved sort in the cache when the following refetch fails', async () => {
    const queryKey = ['organizations', 'org_1', 'document-views', 'view_1'];
    const saved = { documentView: { sortField: 'name', sortOrder: 'asc' } };
    queryClient.setQueryData(queryKey, {
      documentView: { sortField: 'documentDate', sortOrder: 'desc' },
    });
    vi.mocked(updateDocumentViewSort).mockResolvedValue(
      saved as Awaited<ReturnType<typeof updateDocumentViewSort>>,
    );

    const observer = new QueryObserver(queryClient, {
      queryKey,
      queryFn: async () => {
        throw new Error('refetch failed');
      },
      retry: false,
      enabled: false,
    });
    const unsubscribe = observer.subscribe(() => {});
    try {
      await updateDocumentViewSortAndCache({
        organizationId: 'org_1',
        documentViewId: 'view_1',
        sortField: 'name',
        sortOrder: 'asc',
      });
      await observer.refetch();
      expect(observer.getCurrentResult().isError).toBe(true);
      expect(queryClient.getQueryData(queryKey)).toEqual(saved);
    } finally {
      unsubscribe();
      queryClient.removeQueries({ queryKey });
    }
  });
});
