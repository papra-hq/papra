import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  batchReprocessDocuments,
  prepareReprocessSelection,
  resolveReprocessDocumentIds,
} from './documents-batch.services';
import { fetchOrganizationDocuments, reprocessDocument } from './documents.services';

vi.mock('./documents.services', () => ({
  fetchOrganizationDocuments: vi.fn(),
  reprocessDocument: vi.fn(),
}));
vi.mock('../shared/http/api-client', () => ({ apiClient: vi.fn() }));

describe('batch reprocessing', () => {
  beforeEach(() => vi.resetAllMocks());

  it('queues only the snapshot shown at confirmation even if new matches appear', async () => {
    const first = [{ id: 'a' }, { id: 'b' }];
    vi.mocked(fetchOrganizationDocuments).mockResolvedValueOnce({
      documents: first,
      documentsCount: 2,
    } as Awaited<ReturnType<typeof fetchOrganizationDocuments>>);
    const confirm = vi.fn(async (count: number) => {
      expect(count).toBe(2);
      vi.mocked(fetchOrganizationDocuments).mockResolvedValue({
        documents: [...first, { id: 'c' }],
        documentsCount: 3,
      } as Awaited<ReturnType<typeof fetchOrganizationDocuments>>);
      return true;
    });
    const ids = await prepareReprocessSelection({
      organizationId: 'org_1',
      filter: { query: 'tag:invoice' },
      confirm,
    });
    await batchReprocessDocuments({ organizationId: 'org_1', documentIds: ids! });
    expect(reprocessDocument).toHaveBeenCalledTimes(2);
    expect(reprocessDocument).not.toHaveBeenCalledWith({
      organizationId: 'org_1',
      documentId: 'c',
    });
    expect(fetchOrganizationDocuments).toHaveBeenCalledTimes(1);
  });

  it('does not return a snapshot when confirmation is cancelled', async () => {
    const ids = await prepareReprocessSelection({
      organizationId: 'org_1',
      filter: { documentIds: ['a'] },
      confirm: async () => false,
    });
    expect(ids).toBeUndefined();
    expect(reprocessDocument).not.toHaveBeenCalled();
  });

  it('queues each selected document exactly once', async () => {
    vi.mocked(reprocessDocument).mockResolvedValue(undefined);
    const result = await batchReprocessDocuments({
      organizationId: 'org_1',
      documentIds: ['a', 'b'],
    });
    expect(result).toEqual({ queuedIds: ['a', 'b'], remainingIds: [] });
    expect(reprocessDocument).toHaveBeenCalledTimes(2);
  });

  it('queues selected documents and stops at a rate limit, preserving the rest', async () => {
    const rateLimit = { status: 429 };
    vi.mocked(reprocessDocument).mockResolvedValueOnce(undefined).mockRejectedValueOnce(rateLimit);
    const result = await batchReprocessDocuments({
      organizationId: 'org_1',
      documentIds: ['a', 'b', 'c'],
    });
    expect(result).toEqual({ queuedIds: ['a'], remainingIds: ['b', 'c'], error: rateLimit });
    expect(reprocessDocument).toHaveBeenCalledTimes(2);
    expect(reprocessDocument).toHaveBeenCalledWith({ organizationId: 'org_1', documentId: 'b' });
  });

  it('resolves every page when all matching documents are selected', async () => {
    const docs = Array.from({ length: 51 }, (_, i) => ({ id: `doc_${i}` }));
    vi.mocked(fetchOrganizationDocuments)
      .mockResolvedValueOnce({ documents: docs.slice(0, 50), documentsCount: 51 } as Awaited<
        ReturnType<typeof fetchOrganizationDocuments>
      >)
      .mockResolvedValueOnce({ documents: docs.slice(50), documentsCount: 51 } as Awaited<
        ReturnType<typeof fetchOrganizationDocuments>
      >);
    const ids = await resolveReprocessDocumentIds({
      organizationId: 'org_1',
      filter: { query: 'tag:invoice' },
    });
    expect(ids).toEqual(docs.map((doc) => doc.id));
    expect(fetchOrganizationDocuments).toHaveBeenLastCalledWith(
      expect.objectContaining({ pageIndex: 1, searchQuery: 'tag:invoice' }),
    );
  });

  it('refuses to process an inconsistent search result', async () => {
    vi.mocked(fetchOrganizationDocuments).mockResolvedValue({ documents: [], documentsCount: 1 });
    await expect(
      resolveReprocessDocumentIds({ organizationId: 'org_1', filter: { query: '' } }),
    ).rejects.toThrow();
    expect(reprocessDocument).not.toHaveBeenCalled();
  });
});
