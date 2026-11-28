import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createTaskStore } from '../server/tasks.js';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const task = {
  title: 'Review invoices', notes: '', priority: 'medium', due_date: '',
  completed: false,
};

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY);
    INSERT INTO users VALUES (1), (2);
    CREATE TABLE tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id),
      title TEXT NOT NULL, notes TEXT NOT NULL, priority TEXT NOT NULL,
      due_date TEXT NOT NULL, completed INTEGER NOT NULL DEFAULT 0
    );
  `);
  return db;
}

test('migration preserves existing tasks and maps completion to board status', t => {
  const db = fixture(t);
  db.exec(`
    INSERT INTO tasks(user_id, title, notes, priority, due_date, completed)
    VALUES (1, 'Open task', '', 'medium', '', 0), (1, 'Finished task', '', 'high', '', 1);
  `);
  const tasks = createTaskStore(db, HttpError).listTasks(1);
  assert.deepEqual(tasks.map(item => item.status), ['done', 'todo']);
  assert.deepEqual(tasks.map(item => item.subtasks), [[], []]);
  assert.equal(createTaskStore(db, HttpError).listTasks(1).length, 2);
});

test('projects and tasks are scoped to the account', t => {
  const store = createTaskStore(fixture(t), HttpError);
  const project = store.putProject(1, { name: 'Finance' });
  const item = store.putTask(1, { ...task, project_id: project.id });
  assert.deepEqual(store.listTasks(2), []);
  assert.throws(() => store.putTask(2, { ...task, project_id: project.id }), { status: 400 });
  assert.throws(() => store.setTaskStatus(2, item.id, { status: 'done' }), { status: 404 });
  store.deleteProject(1, project.id);
  assert.equal(store.listTasks(1)[0].project_id, null);
});

test('completion creates one recurring successor with reset subtasks and retains the monthly anchor', t => {
  const store = createTaskStore(fixture(t), HttpError);
  const january = store.putTask(1, {
    ...task, repeat: 'monthly', due_date: '2028-01-31', subtasks: [{ title: 'Check totals' }],
  });
  store.setSubtaskStatus(1, january.id, january.subtasks[0].id, { completed: true });
  const { next_task: february } = store.setTaskStatus(1, january.id, { status: 'done' });
  assert.equal(february.due_date, '2028-02-29');
  assert.equal(february.subtasks[0].completed, 0);
  assert.equal(store.setTaskStatus(1, january.id, { status: 'done' }).next_task, undefined);
  const { next_task: march } = store.setTaskStatus(1, february.id, { status: 'done' });
  assert.equal(march.due_date, '2028-03-31');
});
