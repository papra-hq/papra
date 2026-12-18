import { createNoopLogger } from '@crowlog/logger';
import { sql } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';
import { setupDatabase } from '../../modules/app/database/database';
import { migrations } from '../migrations.registry';
import { runMigrations } from '../migrations.usecases';
import { documentsFtsNotesMigration } from './0029-documents-fts-notes.migration';

describe('0029-documents-fts-notes migration', () => {
  test('the notes of existing documents are indexed in the FTS table, documents without notes are still searchable', async () => {
    const { db } = setupDatabase({ url: ':memory:' });

    await runMigrations({
      db,
      migrations: migrations.slice(0, migrations.indexOf(documentsFtsNotesMigration)),
      logger: createNoopLogger(),
    });

    await db.batch([
      db.run(
        sql`INSERT INTO organizations(id, name, created_at, updated_at) VALUES ('org_1', 'Test Organization', 0, 0)`,
      ),
      db.run(sql`INSERT INTO documents(id, organization_id, original_name, name, mime_type, original_storage_key, original_sha256_hash, content, notes, created_at, updated_at)
        VALUES
        ('doc1', 'org_1', 'Invoice', 'Invoice', 'text/plain', 'key1', 'hash1', 'Lorem ipsum', 'Paid by bank transfer', 0, 0),
        ('doc2', 'org_1', 'Receipt', 'Receipt', 'text/plain', 'key2', 'hash2', 'Dolor sit amet', NULL, 0, 0)
      `),
      db.run(sql`INSERT INTO documents_fts(document_id, organization_id, name, content)
        SELECT id, organization_id, name, content FROM documents`),
    ]);

    await documentsFtsNotesMigration.up({ db });

    const { rows: notesSearch } = await db.run(
      sql`SELECT document_id FROM documents_fts WHERE documents_fts = 'notes:transfer'`,
    );
    const { rows: contentSearch } = await db.run(
      sql`SELECT document_id FROM documents_fts WHERE documents_fts = 'dolor'`,
    );

    expect(notesSearch).to.eql([{ document_id: 'doc1' }]);
    expect(contentSearch).to.eql([{ document_id: 'doc2' }]);
  });
});
