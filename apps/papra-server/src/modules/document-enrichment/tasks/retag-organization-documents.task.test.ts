import { describe, expect, test, vi } from 'vitest';
import { buildQueueOrganizationRetagging } from './retag-organization-documents.task';

describe('buildQueueOrganizationRetagging', () => {
  test('queues only undeleted documents with extracted content', async () => {
    async function* getDocuments() {
      yield { id: 'doc_1', content: 'Extracted text' } as never;
      yield { id: 'doc_2', content: '  ' } as never;
      yield { id: 'doc_3', content: 'More extracted text' } as never;
    }

    const scheduleJob = vi.fn().mockResolvedValue({ jobId: 'job_1' });
    const queueRetagging = buildQueueOrganizationRetagging({
      documentsRepository: {
        getAllOrganizationUndeletedDocumentsIterator: getDocuments,
      } as never,
      taskServices: { scheduleJob } as never,
    });

    const result = await queueRetagging({ organizationId: 'org_1' });

    expect(result.queuedCount).toEqual(2);
    expect(scheduleJob).toHaveBeenCalledTimes(2);
    expect(scheduleJob).toHaveBeenNthCalledWith(1, {
      taskName: 'enrich-document',
      data: { documentId: 'doc_1', organizationId: 'org_1', capabilities: ['auto-tagging'] },
    });
    expect(scheduleJob).toHaveBeenNthCalledWith(2, {
      taskName: 'enrich-document',
      data: { documentId: 'doc_3', organizationId: 'org_1', capabilities: ['auto-tagging'] },
    });
  });
});
