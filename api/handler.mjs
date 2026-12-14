import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import worker from '../dist/server/index.js';

const dataDirectory = process.env.VERCEL ? '/tmp/safeshift-data' : join(process.cwd(), 'data');
mkdirSync(dataDirectory, { recursive: true });
const database = new DatabaseSync(join(dataDirectory, 'safeshift.sqlite'));
const migrationsDir = join(process.cwd(), 'drizzle');

function transaction(operation) {
  database.exec('BEGIN IMMEDIATE');
  try {
    const result = operation();
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

database.exec('CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY)');
for (const name of readdirSync(migrationsDir).filter((file) => file.endsWith('.sql')).sort()) {
  transaction(() => {
    if (database.prepare('SELECT name FROM local_migrations WHERE name = ?').get(name)) return;
    database.exec(readFileSync(join(migrationsDir, name), 'utf8'));
    database.prepare('INSERT INTO local_migrations VALUES (?)').run(name);
  });
}

function prepare(sql, args = []) {
  return {
    bind: (...values) => prepare(sql, values),
    first: () => database.prepare(sql).get(...args),
    run: () => ({ meta: database.prepare(sql).run(...args) }),
  };
}

const env = {
  GPS_DB: {
    prepare,
    batch: (statements) => transaction(() => statements.map((statement) => statement.run())),
  },
};

export default async function handler(req, res) {
  try {
    const proto = req.headers['x-forwarded-proto'] || 'https';
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
    const url = new URL(req.url || '/', `${proto}://${host}`);

    const init = {
      method: req.method,
      headers: req.headers,
    };

    if (!['GET', 'HEAD'].includes(req.method)) {
      const chunks = [];
      for await (const chunk of req) {
        chunks.push(chunk);
      }
      if (chunks.length > 0) {
        init.body = Buffer.concat(chunks);
      }
    }

    const response = await worker.fetch(new Request(url, init), env);
    res.statusCode = response.status;
    response.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });
    const body = Buffer.from(await response.arrayBuffer());
    res.end(body);
  } catch (error) {
    console.error('SafeShift Vercel handler error:', error);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'text/plain');
    res.end('SafeShift could not complete the request.');
  }
}
