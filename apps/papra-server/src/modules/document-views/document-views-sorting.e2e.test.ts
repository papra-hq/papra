import { describe, expect, test } from 'vitest';
import { createInMemoryDatabase } from '../app/database/database.test-utils';
import { createServer } from '../app/server';
import { createTestServerDependencies } from '../app/server.test-utils';
import { overrideConfig } from '../config/config.test-utils';
import { ORGANIZATION_ROLES } from '../organizations/organizations.constants';

const userId = 'usr_111111111111111111111111';
const organizationId = 'org_222222222222222222222222';

describe('saved view sorting', () => {
  test('sort is saved on creation and changes persist without overwriting the query', async () => {
    const { db } = await createInMemoryDatabase({
      users: [{ id: userId, email: 'user@example.com' }],
      organizations: [{ id: organizationId, name: 'Org' }],
      organizationMembers: [{ organizationId, userId, role: ORGANIZATION_ROLES.OWNER }],
    });
    const { app } = createServer(
      createTestServerDependencies({ db, config: overrideConfig({ env: 'test' }) }),
    );
    const base = `/api/organizations/${organizationId}/document-views`;
    const request = async (url: string, method: string, body: object) =>
      app.request(
        url,
        {
          method,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
        { loggedInUserId: userId },
      );

    const created = await request(base, 'POST', {
      name: 'Invoices',
      query: 'tag:invoice',
      sortField: 'name',
      sortOrder: 'asc',
    });
    expect(created.status).toBe(200);
    const { documentView } = (await created.json()) as {
      documentView: { id: string; sortField: string; sortOrder: string };
    };
    expect(documentView).toMatchObject({ sortField: 'name', sortOrder: 'asc' });
    const sortUrl = `${base}/${documentView.id}/sort`;
    expect((await request(sortUrl, 'PATCH', { sortField: 'size', sortOrder: 'asc' })).status).toBe(
      400,
    );
    expect(
      (await request(sortUrl, 'PATCH', { sortField: 'createdAt', sortOrder: 'desc' })).status,
    ).toBe(200);
    const list = await app.request(base, {}, { loggedInUserId: userId });
    const result = (await list.json()) as { documentViews: object[] };
    expect(result.documentViews).toContainEqual(
      expect.objectContaining({
        id: documentView.id,
        name: 'Invoices',
        query: 'tag:invoice',
        sortField: 'createdAt',
        sortOrder: 'desc',
      }),
    );
  });
});
