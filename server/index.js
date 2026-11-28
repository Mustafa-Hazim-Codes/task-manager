import { createServer } from 'node:http';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve, dirname, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createTaskStore } from './tasks.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const databasePath = resolve(process.env.DATABASE_PATH || resolve(root, 'data/taskdesk.sqlite'));
await mkdir(dirname(databasePath), { recursive: true });
const db = new DatabaseSync(databasePath);
db.exec(`
  PRAGMA busy_timeout = 5000;
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
    salt TEXT NOT NULL, password_hash TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
    expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL, notes TEXT NOT NULL, priority TEXT NOT NULL,
    due_date TEXT NOT NULL, completed INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS tasks_by_user ON tasks(user_id, id);
`);

const scryptAsync = promisify(scrypt);
const sessionAge = 7 * 24 * 60 * 60 * 1000;
const port = Number(process.env.PORT || 3004);
const origin = process.env.APP_ORIGIN ? new URL(process.env.APP_ORIGIN).origin : null;
const secure = origin?.startsWith('https://');
const dev = process.argv.includes('--dev');
const attempts = new Map();
const blankSalt = randomBytes(16).toString('hex');
let activeHashes = 0;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const store = createTaskStore(db, HttpError);

function reply(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function body(req, maxBytes = 16_384) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new HttpError(415, 'Send a JSON request.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) {
      req.resume();
      throw new HttpError(413, 'Request is too large.');
    }
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString());
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch {
    throw new HttpError(400, 'Invalid request.');
  }
}

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

function cookie(value, age) {
  return `taskdesk_session=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
}

function sessionToken(req) {
  const token = /(?:^|;\s*)taskdesk_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  return token ? digest(token) : null;
}

function currentUser(req) {
  const token = sessionToken(req);
  if (!token) return null;
  return db.prepare(`
    SELECT users.id, users.name, users.email FROM users JOIN sessions ON users.id = sessions.user_id
    WHERE sessions.token = ? AND sessions.expires > ?
  `).get(token, Date.now()) || null;
}

async function passwordHash(password, salt) {
  if (activeHashes >= 2) throw new HttpError(429, 'Please wait a moment and try again.');
  activeHashes++;
  try {
    return await scryptAsync(password, salt, 64, { N: 2 ** 17, r: 8, p: 1, maxmem: 192 * 1024 ** 2 });
  } finally {
    activeHashes--;
  }
}

function limitAuth(req) {
  const now = Date.now();
  const ip = req.socket.remoteAddress;
  let entry = attempts.get(ip);
  if (!entry || entry.until <= now) {
    entry = { count: 0, until: now + 15 * 60 * 1000 };
    attempts.set(ip, entry);
  }
  if (++entry.count > 20) throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.');
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of attempts) {
    if (entry.until <= now) attempts.delete(ip);
  }
  db.prepare('DELETE FROM sessions WHERE expires <= ?').run(now);
}, 60_000).unref();

async function authenticate(req, res, register) {
  limitAuth(req);
  const input = await body(req);
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || password.length > 128) {
    throw new HttpError(400, 'Enter a valid email address and password.');
  }
  let user;
  if (register) {
    if (!name || name.length > 60 || password.length < 12) {
      throw new HttpError(400, 'Enter a name and a password with at least 12 characters.');
    }
    const salt = randomBytes(16).toString('hex');
    const hash = await passwordHash(password, salt);
    user = db.prepare(`
      INSERT INTO users(name, email, salt, password_hash) VALUES (?, ?, ?, ?)
      ON CONFLICT(email) DO NOTHING RETURNING id, name, email
    `).get(name, email, salt, hash.toString('hex'));
    if (!user) throw new HttpError(409, 'An account already exists for this email.');
  } else {
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    const hash = await passwordHash(password, row?.salt || blankSalt);
    if (!row || !timingSafeEqual(hash, Buffer.from(row.password_hash, 'hex'))) {
      throw new HttpError(401, 'Email or password is incorrect.');
    }
    user = { id: row.id, name: row.name, email: row.email };
  }
  const previous = sessionToken(req);
  if (previous) db.prepare('DELETE FROM sessions WHERE token = ?').run(previous);
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(digest(token), user.id, Date.now() + sessionAge);
  res.setHeader('Set-Cookie', cookie(token, sessionAge / 1000));
  reply(res, register ? 201 : 200, { user });
}

async function api(req, res, path) {
  const method = req.method;
  if (method !== 'GET' && req.headers.origin !== (origin || `http://${req.headers.host}`)) {
    throw new HttpError(403, 'The request must come from the Taskdesk app.');
  }
  if (method === 'GET' && path === '/api/session') return reply(res, 200, { user: currentUser(req) });
  if (method === 'POST' && path === '/api/register') return authenticate(req, res, true);
  if (method === 'POST' && path === '/api/login') return authenticate(req, res, false);
  if (method === 'POST' && path === '/api/logout') {
    const token = sessionToken(req);
    if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    res.setHeader('Set-Cookie', cookie('', 0));
    return reply(res, 200, { user: null });
  }
  const user = currentUser(req);
  if (!user) throw new HttpError(401, 'Sign in to access your tasks.');
  if (path === '/api/tasks') {
    if (method === 'GET') return reply(res, 200, store.listTasks(user.id));
    if (method === 'POST') return reply(res, 201, store.putTask(user.id, await body(req, 32_768)));
  }
  if (path === '/api/projects') {
    if (method === 'GET') return reply(res, 200, store.listProjects(user.id));
    if (method === 'POST') return reply(res, 201, store.putProject(user.id, await body(req)));
  }
  const task = /^\/api\/tasks\/([1-9]\d{0,14})$/.exec(path);
  if (task) {
    const id = Number(task[1]);
    if (method === 'PUT') return reply(res, 200, store.putTask(user.id, await body(req, 32_768), id));
    if (method === 'PATCH') return reply(res, 200, store.setTaskStatus(user.id, id, await body(req)));
    if (method === 'DELETE') return reply(res, 200, store.deleteTask(user.id, id));
  }
  const project = /^\/api\/projects\/([1-9]\d{0,14})$/.exec(path);
  if (project) {
    const id = Number(project[1]);
    if (method === 'PUT') return reply(res, 200, store.putProject(user.id, await body(req), id));
    if (method === 'DELETE') return reply(res, 200, store.deleteProject(user.id, id));
  }
  const subtask = /^\/api\/tasks\/([1-9]\d{0,14})\/subtasks\/([1-9]\d{0,14})$/.exec(path);
  if (subtask && method === 'PATCH') {
    return reply(res, 200, store.setSubtaskStatus(user.id, Number(subtask[1]), Number(subtask[2]), await body(req)));
  }
  throw new HttpError(404, 'The requested item could not be found.');
}

const vite = dev && await import('vite').then(({ createServer }) => createServer({
  root,
  publicDir: false,
  server: {
    middlewareMode: true,
    hmr: false,
    fs: {
      allow: [root],
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/**', '**/server/**', databasePath, databasePath + '-*']
    }
  }
}));
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (path.startsWith('/api/')) return await api(req, res, path);
    if (vite) return vite.middlewares(req, res, () => reply(res, 404, { error: 'Page not found.' }));
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed.');
    const file = path === '/' ? 'index.html' : path.slice(1);
    if (file !== 'index.html' && !/^assets\/[\w.-]+\.(js|css)$/.test(file)) {
      throw new HttpError(404, 'Page not found.');
    }
    let contents;
    try {
      contents = await readFile(resolve(root, 'dist', file));
    } catch (error) {
      if (error.code === 'ENOENT') throw new HttpError(404, 'Page not found. Build the frontend first.');
      throw error;
    }
    res.writeHead(200, {
      'Content-Type': mime[extname(basename(file))],
      'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    });
    res.end(req.method === 'HEAD' ? undefined : contents);
  } catch (error) {
    if (!error.status) console.error(error);
    if (!res.headersSent && !res.destroyed) {
      reply(res, error.status || 500, { error: error.status ? error.message : 'Something went wrong. Try again.' });
    }
  }
}).listen(port, process.env.HOST || '127.0.0.1', () => console.log(`Taskdesk is listening on port ${port}`));
