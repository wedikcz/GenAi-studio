import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  // eslint-disable-next-line no-var
  var _postgresPool: Pool | undefined;
}

export const isDatabaseConfigured = Boolean(
  process.env['SQL_HOST']?.trim() &&
    process.env['SQL_USER']?.trim() &&
    process.env['SQL_DB_NAME']?.trim()
);

export const createPool = (): Pool => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

type NexusDb = NodePgDatabase<typeof schema>;

function createMockDb(): NexusDb {
  console.warn('[AI Studio] Database not connected (SQL_HOST/SQL_USER/SQL_DB_NAME missing) — using mock');

  const createQueryBuilder = () => {
    const promise = Promise.resolve([] as unknown[]);
    const builder: Record<string, unknown> = {
      then: promise.then.bind(promise),
      catch: promise.catch.bind(promise),
      finally: promise.finally.bind(promise),
    };
    const chain = new Proxy(builder, {
      get(target, prop) {
        if (prop in target) return target[prop as string];
        return () => chain;
      },
    });
    return chain;
  };

  const mock = {
    select: () => createQueryBuilder(),
    selectDistinct: () => createQueryBuilder(),
    insert: () => createQueryBuilder(),
    update: () => createQueryBuilder(),
    delete: () => createQueryBuilder(),
    execute: async () => ({ rows: [], rowCount: 0 }),
    transaction: async <T>(fn: (tx: NexusDb) => Promise<T>): Promise<T> => fn(mock as unknown as NexusDb),
  };

  return mock as unknown as NexusDb;
}

let db: NexusDb;
if (isDatabaseConfigured) {
  try {
    const pool = createPool();
    db = drizzle(pool, { schema });
  } catch {
    db = createMockDb();
  }
} else {
  db = createMockDb();
}

export { db };
