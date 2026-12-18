import type { Migration } from '../migrations.types';
import { sql } from 'drizzle-orm';

export const documentsFtsNotesMigration = {
  name: 'documents-fts-notes',

  up: async ({ db }) => {
    await db.batch([
      db.run(sql`DROP TABLE IF EXISTS documents_fts`),

      // Recreate the FTS table with a notes column so document notes are searchable
      db.run(sql`CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts USING fts5(
        document_id,
        organization_id,
        name,
        content,
        notes,
        prefix='2 3 4'
      )`),

      db.run(sql`INSERT INTO documents_fts(document_id, organization_id, name, content, notes)
        SELECT id, organization_id, name, content, COALESCE(notes, '') FROM documents`),
    ]);
  },

  down: async ({ db }) => {
    await db.batch([
      db.run(sql`DROP TABLE IF EXISTS documents_fts`),

      db.run(sql`CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts USING fts5(
        document_id,
        organization_id,
        name,
        content,
        prefix='2 3 4'
      )`),

      db.run(sql`INSERT INTO documents_fts(document_id, organization_id, name, content)
        SELECT id, organization_id, name, content FROM documents`),
    ]);
  },
} satisfies Migration;
