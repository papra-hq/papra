import { queryClient } from '@/modules/shared/query/query-client';
import { updateDocumentViewSort } from './document-views.services';

export async function updateDocumentViewSortAndCache(
  params: Parameters<typeof updateDocumentViewSort>[0],
) {
  const result = await updateDocumentViewSort(params);
  queryClient.setQueryData(
    ['organizations', params.organizationId, 'document-views', params.documentViewId],
    result,
  );
  return result;
}
