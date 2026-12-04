import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchOrganizationDocuments } from '../documents/documents.services';
import { fetchDocumentViewDocuments } from './document-views.services';

vi.mock('../documents/documents.services', () => ({
  fetchOrganizationDocuments: vi.fn(),
}));
vi.mock('../shared/http/api-client', () => ({ apiClient: vi.fn() }));

describe('fetchDocumentViewDocuments', () => {
  beforeEach(() => vi.clearAllMocks());

  it('requests the same default document-date order as the Documents page', async () => {
    await fetchDocumentViewDocuments({
      organizationId: 'org_123',
      searchQuery: 'tag:invoice',
      pageIndex: 2,
      pageSize: 10,
    });

    expect(fetchOrganizationDocuments).toHaveBeenCalledWith({
      organizationId: 'org_123',
      searchQuery: 'tag:invoice',
      pageIndex: 2,
      pageSize: 10,
      sortField: 'documentDate',
      sortOrder: 'desc',
    });
  });

  it('uses the saved sort when requesting a view', async () => {
    await fetchDocumentViewDocuments({
      organizationId: 'org_123',
      searchQuery: 'tag:invoice',
      pageIndex: 0,
      pageSize: 10,
      sortField: 'name',
      sortOrder: 'asc',
    });
    expect(fetchOrganizationDocuments).toHaveBeenCalledWith(
      expect.objectContaining({
        sortField: 'name',
        sortOrder: 'asc',
      }),
    );
  });
});
