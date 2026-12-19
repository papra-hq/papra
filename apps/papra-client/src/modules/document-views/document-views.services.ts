import type { AsDto } from '../shared/http/http-client.types';
import type { DocumentView } from './document-views.types';
import type {
  DocumentSearchSortField,
  DocumentSearchSortOrder,
} from '../documents/documents.constants';
import {
  DEFAULT_DOCUMENT_SEARCH_SORT_FIELD,
  DEFAULT_DOCUMENT_SEARCH_SORT_ORDER,
} from '../documents/documents.constants';
import { fetchOrganizationDocuments } from '../documents/documents.services';
import { apiClient } from '../shared/http/api-client';
import { coerceDates } from '../shared/http/http-client.models';

export async function fetchDocumentViewDocuments({
  organizationId,
  searchQuery,
  pageIndex,
  pageSize,
  sortField = DEFAULT_DOCUMENT_SEARCH_SORT_FIELD,
  sortOrder = DEFAULT_DOCUMENT_SEARCH_SORT_ORDER,
}: {
  organizationId: string;
  searchQuery: string;
  pageIndex: number;
  pageSize: number;
  sortField?: DocumentSearchSortField;
  sortOrder?: DocumentSearchSortOrder;
}) {
  return fetchOrganizationDocuments({
    organizationId,
    searchQuery,
    pageIndex,
    pageSize,
    sortField,
    sortOrder,
  });
}

export async function fetchDocumentViews({ organizationId }: { organizationId: string }) {
  const { documentViews } = await apiClient<{ documentViews: AsDto<DocumentView>[] }>({
    path: `/api/organizations/${organizationId}/document-views`,
    method: 'GET',
  });

  return { documentViews: documentViews.map(coerceDates) };
}

export async function fetchDocumentView({
  organizationId,
  documentViewId,
}: {
  organizationId: string;
  documentViewId: string;
}) {
  const { documentViews } = await fetchDocumentViews({ organizationId });
  const documentView = documentViews.find((d) => d.id === documentViewId);
  return { documentView };
}

export async function createDocumentView({
  organizationId,
  name,
  query,
  description,
  sortField,
  sortOrder,
}: {
  organizationId: string;
  name: string;
  query: string;
  description?: string | null;
  sortField?: DocumentSearchSortField;
  sortOrder?: DocumentSearchSortOrder;
}) {
  const { documentView } = await apiClient<{ documentView: AsDto<DocumentView> }>({
    path: `/api/organizations/${organizationId}/document-views`,
    method: 'POST',
    body: { name, query, description, sortField, sortOrder },
  });

  return { documentView: coerceDates(documentView) };
}

export async function updateDocumentViewSort({
  organizationId,
  documentViewId,
  sortField,
  sortOrder,
}: {
  organizationId: string;
  documentViewId: string;
  sortField: DocumentSearchSortField;
  sortOrder: DocumentSearchSortOrder;
}) {
  const { documentView } = await apiClient<{ documentView: AsDto<DocumentView> }>({
    method: 'PATCH',
    path: `/api/organizations/${organizationId}/document-views/${documentViewId}/sort`,
    body: { sortField, sortOrder },
  });
  return { documentView: coerceDates(documentView) };
}

export async function updateDocumentView({
  organizationId,
  documentViewId,
  name,
  query,
  description,
}: {
  organizationId: string;
  documentViewId: string;
  name?: string;
  query?: string;
  description?: string | null;
}) {
  const { documentView } = await apiClient<{ documentView: AsDto<DocumentView> }>({
    path: `/api/organizations/${organizationId}/document-views/${documentViewId}`,
    method: 'PUT',
    body: { name, query, description },
  });

  return { documentView: coerceDates(documentView) };
}

export async function deleteDocumentView({
  organizationId,
  documentViewId,
}: {
  organizationId: string;
  documentViewId: string;
}) {
  await apiClient({
    path: `/api/organizations/${organizationId}/document-views/${documentViewId}`,
    method: 'DELETE',
  });
}
