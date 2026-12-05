import { apiClient } from '../shared/http/api-client';
import { fetchOrganizationDocuments, reprocessDocument } from './documents.services';

export type BatchTargetFilter = { documentIds: string[] } | { query: string };

export async function resolveReprocessDocumentIds({
  organizationId,
  filter,
}: {
  organizationId: string;
  filter: BatchTargetFilter;
}): Promise<string[]> {
  if ('documentIds' in filter) return filter.documentIds;

  const ids: string[] = [];
  const pageSize = 50;
  let total = 0;
  do {
    const { documents, documentsCount } = await fetchOrganizationDocuments({
      organizationId,
      searchQuery: filter.query,
      pageIndex: ids.length / pageSize,
      pageSize,
    });
    if (ids.length > 0 && documentsCount !== total) throw new Error('Document selection changed');
    total = documentsCount;
    if (documents.length < pageSize && ids.length + documents.length < total)
      throw new Error('Document selection changed');
    ids.push(...documents.map((document) => document.id));
  } while (ids.length < total);

  if (ids.length !== total || new Set(ids).size !== total)
    throw new Error('Document selection changed');
  return ids;
}

export async function prepareReprocessSelection({
  organizationId,
  filter,
  confirm,
}: {
  organizationId: string;
  filter: BatchTargetFilter;
  confirm: (count: number) => Promise<boolean>;
}): Promise<string[] | undefined> {
  const ids = await resolveReprocessDocumentIds({ organizationId, filter });
  if (ids.length === 0) throw new Error('No documents selected');
  return (await confirm(ids.length)) ? ids : undefined;
}

export async function batchReprocessDocuments({
  organizationId,
  documentIds,
}: {
  organizationId: string;
  documentIds: string[];
}): Promise<{ queuedIds: string[]; remainingIds: string[]; error?: unknown }> {
  const queuedIds: string[] = [];
  for (const documentId of documentIds) {
    try {
      await reprocessDocument({ organizationId, documentId });
      queuedIds.push(documentId);
    } catch (error) {
      return { queuedIds, remainingIds: documentIds.slice(queuedIds.length), error };
    }
  }
  return { queuedIds, remainingIds: [] };
}

export async function batchTrashDocuments({
  organizationId,
  filter,
}: {
  organizationId: string;
  filter: BatchTargetFilter;
}) {
  await apiClient({
    method: 'POST',
    path: `/api/organizations/${organizationId}/documents/batch/trash`,
    body: { filter },
  });
}

export async function batchUpdateDocumentTags({
  organizationId,
  filter,
  addTagIds,
  removeTagIds,
}: {
  organizationId: string;
  filter: BatchTargetFilter;
  addTagIds?: string[];
  removeTagIds?: string[];
}) {
  await apiClient({
    method: 'POST',
    path: `/api/organizations/${organizationId}/documents/batch/tags`,
    body: { filter, addTagIds, removeTagIds },
  });
}
