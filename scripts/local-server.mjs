import {createServer} from 'node:http';
import {mkdirSync, readdirSync, readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from '../dist/server/index.js';

const dataDirectory = new URL('../data/', import.meta.url);
mkdirSync(dataDirectory, {recursive:true});
const database = new DatabaseSync(new URL('safeshift.sqlite', dataDirectory));
const migrations = new URL('../drizzle/', import.meta.url);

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
for (const name of readdirSync(migrations).filter(file => file.endsWith('.sql')).sort()) {
  transaction(() => {
    if (database.prepare('SELECT name FROM local_migrations WHERE name = ?').get(name)) return;
    database.exec(readFileSync(new URL(name, migrations), 'utf8'));
    database.prepare('INSERT INTO local_migrations VALUES (?)').run(name);
  });
}

function prepare(sql, args = []) {
  return {
    bind: (...values) => prepare(sql, values),
    first: () => database.prepare(sql).get(...args),
    run: () => ({meta:database.prepare(sql).run(...args)})
  };
}
const env = {
  GPS_DB: {
    prepare,
    batch: statements => transaction(() => statements.map(statement => statement.run()))
  }
};

const port = Number(process.env.PORT || 5173);
const origin = `http://localhost:${port}`;
const server = createServer(async (incoming, outgoing) => {
  try {
    const init = {method:incoming.method, headers:incoming.headers};
    if (!['GET', 'HEAD'].includes(incoming.method)) {
      init.body = incoming;
      init.duplex = 'half';
    }
    const url = new URL(incoming.url, origin);
    if (url.origin !== origin) {
      outgoing.writeHead(400).end();
      return;
    }
    const response = await worker.fetch(new Request(url, init), env);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error(error);
    outgoing.writeHead(500, {'Content-Type':'text/plain'}).end('SafeShift could not complete the request.');
  }
});
server.listen(port, 'localhost', () => console.log(`SafeShift is running at ${origin}`));
