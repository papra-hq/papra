import type { Migration } from '../migrations.types';
import { sql } from 'drizzle-orm';

export const documentViewSortingMigration = {
  name: 'document-view-sorting',
  up: async ({ db }) => {
    const { rows } = await db.run(sql`PRAGMA table_info(document_views)`);
    if (!rows.some((column) => column.name === 'sort_field')) {
      await db.run(
        sql`ALTER TABLE document_views ADD COLUMN sort_field TEXT NOT NULL DEFAULT 'documentDate'`,
      );
    }
    if (!rows.some((column) => column.name === 'sort_order')) {
      await db.run(
        sql`ALTER TABLE document_views ADD COLUMN sort_order TEXT NOT NULL DEFAULT 'desc'`,
      );
    }
  },
  down: async ({ db }) => {
    await db.run(sql`ALTER TABLE document_views DROP COLUMN sort_order`);
    await db.run(sql`ALTER TABLE document_views DROP COLUMN sort_field`);
  },
} satisfies Migration;
