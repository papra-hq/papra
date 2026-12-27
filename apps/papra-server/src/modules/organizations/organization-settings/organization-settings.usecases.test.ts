import { describe, expect, test } from 'vitest';
import { createInMemoryDatabase } from '../../app/database/database.test-utils';
import { overrideConfig } from '../../config/config.test-utils';
import { createOrganizationSettingsRepository } from './organization-settings.repository';
import { resolveOrganizationSettings } from './organization-settings.usecases';

describe('organization settings usecases', () => {
  test('defaults the auto-tagging language to English', async () => {
    const { db } = await createInMemoryDatabase({
      organizations: [{ id: 'org_1', name: 'Organization 1' }],
    });

    const { organizationSettings } = await resolveOrganizationSettings({
      organizationId: 'org_1',
      config: overrideConfig(),
      organizationSettingsRepository: createOrganizationSettingsRepository({ db }),
    });

    expect(organizationSettings.ai.autoTagging.language).toEqual('en');
  });

  test('defaults unsupported auto-tagging languages to English', async () => {
    const { db } = await createInMemoryDatabase({
      organizations: [{ id: 'org_1', name: 'Organization 1' }],
    });
    const organizationSettingsRepository = createOrganizationSettingsRepository({ db });

    await organizationSettingsRepository.createOrUpdateOrganizationSettings({
      organizationId: 'org_1',
      settings: { aiAutoTaggingLanguage: 'unsupported' },
    });

    const { organizationSettings } = await resolveOrganizationSettings({
      organizationId: 'org_1',
      config: overrideConfig(),
      organizationSettingsRepository,
    });

    expect(organizationSettings.ai.autoTagging.language).toEqual('en');
  });
});
