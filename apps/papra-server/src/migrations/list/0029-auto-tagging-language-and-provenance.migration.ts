import type { Migration } from '../migrations.types';
import { sql } from 'drizzle-orm';

export const autoTaggingLanguageAndProvenanceMigration = {
  name: 'auto-tagging-language-and-provenance',

  up: async ({ db }) => {
    await db.batch([
      db.run(sql`ALTER TABLE organization_settings ADD COLUMN ai_auto_tagging_language text`),
      db.run(sql`
        CREATE TABLE "auto_tagged_documents_tags" (
          document_id text NOT NULL REFERENCES documents(id) ON UPDATE cascade ON DELETE cascade,
          tag_id text NOT NULL REFERENCES tags(id) ON UPDATE cascade ON DELETE cascade,
          PRIMARY KEY (document_id, tag_id)
        )
      `),
    ]);
  },

  down: async ({ db }) => {
    await db.batch([
      db.run(sql`DROP TABLE auto_tagged_documents_tags`),
      db.run(sql`ALTER TABLE organization_settings DROP COLUMN ai_auto_tagging_language`),
    ]);
  },
} satisfies Migration;
