import { sql } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';
import { setupDatabase } from '../../modules/app/database/database';
import { documentViewSortingMigration } from './0029-document-view-sorting.migration';

describe('document view sorting migration', () => {
  test('existing views receive the Documents page default and rollback preserves the view', async () => {
    const { db } = setupDatabase({ url: ':memory:' });
    await db.run(sql`CREATE TABLE document_views (id TEXT PRIMARY KEY, name TEXT NOT NULL)`);
    await db.run(sql`INSERT INTO document_views (id, name) VALUES ('existing', 'Invoices')`);
    await documentViewSortingMigration.up({ db });
    await documentViewSortingMigration.up({ db });
    const upgraded = await db.run(sql`SELECT id, sort_field, sort_order FROM document_views`);
    expect(upgraded.rows[0]).toMatchObject({
      id: 'existing',
      sort_field: 'documentDate',
      sort_order: 'desc',
    });
    await documentViewSortingMigration.down({ db });
    const rolledBack = await db.run(sql`SELECT id, name FROM document_views`);
    expect(rolledBack.rows[0]).toMatchObject({ id: 'existing', name: 'Invoices' });
  });
});
