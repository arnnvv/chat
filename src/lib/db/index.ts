import { Pool } from "@neondatabase/serverless";
import { appConfig } from "../config";

export type SqlParameter =
  | boolean
  | Date
  | number
  | string
  | null
  | readonly number[]
  | readonly string[];

/** A query. Values never become part of its text, only its parameters. */
export type Sql = <Row>(
  strings: TemplateStringsArray,
  ...values: readonly SqlParameter[]
) => Promise<Row[]>;

export type Db = Sql & {
  /** Commits what `run` did, or none of it if it throws. */
  transaction<T>(run: (sql: Sql) => Promise<T>): Promise<T>;
};

type Query = (
  text: string,
  params: SqlParameter[],
) => Promise<{ rows: unknown[] }>;

export const createSql =
  (query: Query): Sql =>
  async <Row>(
    strings: TemplateStringsArray,
    ...values: readonly SqlParameter[]
  ) => {
    const text = strings.reduce(
      (before, part, index) => `${before}$${index}${part}`,
    );
    return (await query(text, [...values])).rows as Row[];
  };

export function createDb(pool: Pool): Db {
  return Object.assign(
    createSql((text, params) => pool.query(text, params)),
    {
      async transaction<T>(run: (sql: Sql) => Promise<T>) {
        const client = await pool.connect();
        // The pool only listens while a connection is idle.
        const onError = (error: Error) =>
          console.error("Database connection:", error);
        client.on("error", onError);
        let broken = false;
        try {
          await client.query("BEGIN");
          const result = await run(
            createSql((text, params) => client.query(text, params)),
          );
          await client.query("COMMIT");
          return result;
        } catch (error) {
          await client.query("ROLLBACK").catch(() => {
            broken = true;
          });
          throw error;
        } finally {
          client.off("error", onError);
          client.release(broken);
        }
      },
    },
  );
}

export const db = createDb(
  new Pool({ connectionString: appConfig.database.connectionString }),
);
