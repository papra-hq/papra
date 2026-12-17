import type { Migration } from '../migrations.types';
import { sql } from 'drizzle-orm';

export const authSessionsSignInProviderMigration = {
  name: 'auth-sessions-sign-in-provider',

  up: async ({ db }) => {
    const tableInfo = await db.run(sql`PRAGMA table_info(auth_sessions)`);
    const existingColumns = tableInfo.rows.map((row) => row.name);

    if (!existingColumns.includes('sign_in_provider_id')) {
      await db.run(sql`ALTER TABLE "auth_sessions" ADD COLUMN "sign_in_provider_id" text;`);
    }
  },

  down: async ({ db }) => {
    await db.run(sql`ALTER TABLE "auth_sessions" DROP COLUMN "sign_in_provider_id";`);
  },
} satisfies Migration;
