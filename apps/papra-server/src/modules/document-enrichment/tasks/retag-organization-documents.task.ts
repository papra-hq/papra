import type { Database } from '../../app/database/database.types';
import type { TaskServices } from '../../tasks/tasks.services';
import type { Config } from '../../config/config.types';
import type { DocumentsRepository } from '../../documents/documents.repository';
import { createDocumentsRepository } from '../../documents/documents.repository';
import { createOrganizationSettingsRepository } from '../../organizations/organization-settings/organization-settings.repository';
import { createResolveOrganizationSettingsUsecase } from '../../organizations/organization-settings/organization-settings.usecases';

export function buildQueueOrganizationRetagging({
  documentsRepository,
  taskServices,
}: {
  documentsRepository: Pick<DocumentsRepository, 'getAllOrganizationUndeletedDocumentsIterator'>;
  taskServices: Pick<TaskServices, 'scheduleJob'>;
}) {
  return async ({ organizationId }: { organizationId: string }) => {
    let queuedCount = 0;

    for await (const document of documentsRepository.getAllOrganizationUndeletedDocumentsIterator(
      { organizationId },
    )) {
      if (document.content.trim().length === 0) {
        continue;
      }

      await taskServices.scheduleJob({
        taskName: 'enrich-document',
        data: { documentId: document.id, organizationId, capabilities: ['auto-tagging'] },
      });
      queuedCount += 1;
    }

    return { queuedCount };
  };
}

export function registerRetagOrganizationDocumentsTask({
  taskServices,
  db,
  config,
}: {
  taskServices: TaskServices;
  db: Database;
  config: Config;
}) {
  taskServices.registerTask({
    taskName: 'retag-organization-documents',
    handler: async ({ data }) => {
      const { organizationId } = data as { organizationId: string };

      if (!config.ai.isEnabled || !config.autoTagging.isEnabled) {
        return;
      }

      const resolveOrganizationSettings = createResolveOrganizationSettingsUsecase({
        config,
        organizationSettingsRepository: createOrganizationSettingsRepository({ db }),
      });
      const { organizationSettings } = await resolveOrganizationSettings({ organizationId });

      if (!organizationSettings.ai.autoTagging.isEnabled) {
        return;
      }

      const documentsRepository = createDocumentsRepository({ db });
      await buildQueueOrganizationRetagging({ documentsRepository, taskServices })({
        organizationId,
      });
    },
  });
}