import { QueryObserver } from '@tanstack/solid-query';
import { describe, expect, it, vi } from 'vitest';
import { queryClient } from '@/modules/shared/query/query-client';
import { updateDocumentViewSortAndCache } from './document-view-sort';
import { updateDocumentViewSort } from './document-views.services';

vi.mock('./document-views.services', () => ({ updateDocumentViewSort: vi.fn() }));

describe('updateDocumentViewSortAndCache', () => {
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
