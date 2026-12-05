import { queryClient } from '@/modules/shared/query/query-client';
import { updateDocumentViewSort } from './document-views.services';

export async function updateDocumentViewSortAndCache(
  params: Parameters<typeof updateDocumentViewSort>[0],
) {
  const result = await updateDocumentViewSort(params);
  queryClient.setQueryData<typeof result>(
    ['organizations', params.organizationId, 'document-views', params.documentViewId],
    (current) =>
      current?.documentView
        ? {
            ...current,
            documentView: {
              ...current.documentView,
              sortField: result.documentView.sortField,
              sortOrder: result.documentView.sortOrder,
            },
          }
        : result,
  );
  return result;
}
