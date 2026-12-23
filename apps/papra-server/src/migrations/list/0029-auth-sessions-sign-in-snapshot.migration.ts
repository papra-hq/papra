import type { Migration } from '../migrations.types';
import { sql } from 'drizzle-orm';

export const authSessionsSignInSnapshotMigration = {
  name: 'auth-sessions-sign-in-snapshot',

  up: async ({ db }) => {
    const tableInfo = await db.run(sql`PRAGMA table_info(auth_sessions)`);
    const existingColumns = tableInfo.rows.map((row) => row.name);

    if (!existingColumns.includes('sign_in_provider_id')) {
      await db.run(sql`ALTER TABLE "auth_sessions" ADD COLUMN "sign_in_provider_id" text;`);
    }

    if (!existingColumns.includes('sign_in_id_token')) {
      await db.run(sql`ALTER TABLE "auth_sessions" ADD COLUMN "sign_in_id_token" text;`);
    }

    if (!existingColumns.includes('sign_in_sid')) {
      await db.run(sql`ALTER TABLE "auth_sessions" ADD COLUMN "sign_in_sid" text;`);
    }
  },

  down: async ({ db }) => {
    await db.run(sql`ALTER TABLE "auth_sessions" DROP COLUMN "sign_in_sid";`);
    await db.run(sql`ALTER TABLE "auth_sessions" DROP COLUMN "sign_in_id_token";`);
    await db.run(sql`ALTER TABLE "auth_sessions" DROP COLUMN "sign_in_provider_id";`);
  },
} satisfies Migration;
