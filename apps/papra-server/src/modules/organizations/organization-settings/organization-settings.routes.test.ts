import { describe, expect, test, vi } from 'vitest';
import { createInMemoryDatabase } from '../../app/database/database.test-utils';
import { createServer } from '../../app/server';
import { createTestServerDependencies } from '../../app/server.test-utils';
import { overrideConfig } from '../../config/config.test-utils';
import { createInMemoryTaskServices } from '../../tasks/tasks.test-utils';
import { ORGANIZATION_ROLES } from '../organizations.constants';
import { organizationSettingsTable } from './organization-settings.tables';

const organizationId = 'org_123456789012345678901234';
const userId = 'usr_123456789012345678901234';

describe('organization settings routes', () => {
  test('changing the tag language validates the locale and queues a retag task', async () => {
    const { db } = await createInMemoryDatabase({
      users: [{ id: userId, email: 'owner@example.com' }],
      organizations: [{ id: organizationId, name: 'Organization' }],
      organizationMembers: [
        { organizationId, userId, role: ORGANIZATION_ROLES.OWNER },
      ],
    });
    await db.insert(organizationSettingsTable).values({
      organizationId,
      aiAutoTaggingEnabled: true,
      aiAutoTaggingLanguage: 'en',
    });

    const config = overrideConfig({
      env: 'test',
      ai: { isEnabled: true },
      autoTagging: { isEnabled: true },
    });
    const taskServices = createInMemoryTaskServices();
    const scheduleJob = vi.spyOn(taskServices, 'scheduleJob');
    const { app } = createServer(
      createTestServerDependencies({ db, config, taskServices }),
    );

    const response = await app.request(
      `/api/organizations/${organizationId}/settings`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ai: { autoTagging: { language: 'fr' } } }),
      },
      { loggedInUserId: userId },
    );

    expect(response.status).toEqual(204);
    expect(scheduleJob).toHaveBeenCalledWith({
      taskName: 'retag-organization-documents',
      data: { organizationId },
    });
  });

  test('rejects tag languages that are not configured UI locales', async () => {
    const { db } = await createInMemoryDatabase({
      users: [{ id: userId, email: 'owner@example.com' }],
      organizations: [{ id: organizationId, name: 'Organization' }],
      organizationMembers: [
        { organizationId, userId, role: ORGANIZATION_ROLES.OWNER },
      ],
    });
    const { app } = createServer(
      createTestServerDependencies({ db, config: overrideConfig({ env: 'test' }) }),
    );

    const response = await app.request(
      `/api/organizations/${organizationId}/settings`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ai: { autoTagging: { language: 'xx' } } }),
      },
      { loggedInUserId: userId },
    );

    expect(response.status).toEqual(400);
  });
});