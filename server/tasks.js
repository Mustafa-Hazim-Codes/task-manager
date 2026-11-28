const taskStatuses = ['todo', 'in_progress', 'done'];
const repeatOptions = ['none', 'daily', 'weekly', 'monthly'];

export function createTaskStore(db, HttpError) {
  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  transaction(() => {
    const { user_version: version } = db.prepare('PRAGMA user_version').get();
    if (version < 1) db.exec(`
      CREATE TABLE projects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id),
        name TEXT NOT NULL COLLATE NOCASE,
        UNIQUE(user_id, name)
      );
      ALTER TABLE tasks ADD COLUMN project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL;
      ALTER TABLE tasks ADD COLUMN repeat TEXT NOT NULL DEFAULT 'none';
      ALTER TABLE tasks ADD COLUMN repeat_day INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE tasks ADD COLUMN next_generated INTEGER NOT NULL DEFAULT 0;
      CREATE INDEX tasks_by_project ON tasks(project_id);
      CREATE TABLE subtasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        completed INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX subtasks_by_task ON subtasks(task_id, id);
    `);
    if (version < 2) db.exec(`
      ALTER TABLE tasks ADD COLUMN in_progress INTEGER NOT NULL DEFAULT 0 CHECK (in_progress IN (0, 1));
      PRAGMA user_version = 2;
    `);
  });

  const selectTasks = `
    SELECT t.id, t.title, t.notes, t.priority, t.due_date, t.completed, t.project_id, t.repeat,
      CASE WHEN t.completed = 1 THEN 'done' WHEN t.in_progress = 1 THEN 'in_progress' ELSE 'todo' END AS status,
      (SELECT json_group_array(json_object('id', s.id, 'title', s.title, 'completed', s.completed) ORDER BY s.id)
       FROM subtasks s WHERE s.task_id = t.id) AS subtasks
    FROM tasks t
  `;
  const byId = db.prepare(selectTasks + ' WHERE t.id = ? AND t.user_id = ?');
  const byUser = db.prepare(selectTasks + ' WHERE t.user_id = ? ORDER BY t.id DESC');
  const projectById = db.prepare('SELECT id, name FROM projects WHERE id = ? AND user_id = ?');
  const addSubtask = db.prepare('INSERT INTO subtasks(task_id, title) VALUES (?, ?)');

  function format(row) {
    return { ...row, subtasks: JSON.parse(row.subtasks) };
  }

  function taskRow(userId, id) {
    const row = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(id, userId);
    if (!row) throw new HttpError(404, 'Task not found.');
    return row;
  }

  function validDueDate(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000')) return false;
    const parsed = new Date(date + 'T00:00:00Z');
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
  }

  function saveSubtasks(taskId, { subtasks = [], removed_subtask_ids: removed = [] }) {
    if (!Array.isArray(subtasks) || !Array.isArray(removed) || subtasks.length > 20 || removed.length > 20) {
      throw new HttpError(400, 'A task can have up to 20 subtasks.');
    }
    const existing = new Set(db.prepare('SELECT id FROM subtasks WHERE task_id = ?').all(taskId).map(row => row.id));
    for (const id of new Set(removed)) {
      if (!existing.has(id)) continue;
      db.prepare('DELETE FROM subtasks WHERE id = ? AND task_id = ?').run(id, taskId);
      existing.delete(id);
    }
    for (const subtask of subtasks) {
      const title = typeof subtask?.title === 'string' ? subtask.title.trim() : '';
      if (!title || title.length > 120) throw new HttpError(400, 'Subtask titles must be 1–120 characters.');
      if (subtask.id === undefined) {
        addSubtask.run(taskId, title);
      } else {
        if (!existing.has(subtask.id)) throw new HttpError(409, 'A subtask changed. Reopen the task and try again.');
        db.prepare('UPDATE subtasks SET title = ? WHERE id = ? AND task_id = ?').run(title, subtask.id, taskId);
      }
    }
    const { count } = db.prepare('SELECT count(*) AS count FROM subtasks WHERE task_id = ?').get(taskId);
    if (count > 20) throw new HttpError(400, 'A task can have up to 20 subtasks.');
  }

  function nextDueDate(task) {
    const date = new Date(task.due_date + 'T00:00:00Z');
    if (task.repeat === 'monthly') {
      date.setUTCMonth(date.getUTCMonth() + 2, 0);
      date.setUTCDate(Math.min(task.repeat_day, date.getUTCDate()));
    } else {
      date.setUTCDate(date.getUTCDate() + (task.repeat === 'weekly' ? 7 : 1));
    }
    const next = date.toISOString().split('T')[0];
    return validDueDate(next) ? next : null;
  }

  const insert = db.prepare(`
    INSERT INTO tasks(user_id, title, notes, priority, due_date, completed, project_id, repeat, repeat_day, in_progress)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
  `);

  function resultWithNext(userId, id) {
    const task = taskRow(userId, id);
    const result = format(byId.get(id, userId));
    if (!task.completed || task.repeat === 'none' || task.next_generated) return result;
    const dueDate = nextDueDate(task);
    if (!dueDate) return result;
    const next = insert.get(userId, task.title, task.notes, task.priority, dueDate, 0, task.project_id, task.repeat, task.repeat_day, 0);
    db.prepare(`
      INSERT INTO subtasks(task_id, title) SELECT ?, title FROM subtasks WHERE task_id = ? ORDER BY id
    `).run(next.id, id);
    db.prepare('UPDATE tasks SET next_generated = 1 WHERE id = ?').run(id);
    return { ...result, next_task: format(byId.get(next.id, userId)) };
  }

  function workflowStatus({ status, completed }, previous) {
    const hasCompleted = typeof completed === 'boolean';
    if (taskStatuses.includes(status) && (completed === undefined || (hasCompleted && completed === (status === 'done')))) {
      return status;
    }
    if (status === undefined && hasCompleted) {
      if (completed) return 'done';
      return previous?.in_progress ? 'in_progress' : 'todo';
    }
    throw new HttpError(400, 'Select a valid status.');
  }

  function putTask(userId, input, id = null) {
    const { title, notes, priority, due_date: date } = input;
    if (typeof title !== 'string' || !title.trim() || title.trim().length > 120 ||
        typeof notes !== 'string' || notes.length > 2000 ||
        !['low', 'medium', 'high'].includes(priority) || typeof date !== 'string') {
      throw new HttpError(400, 'Check the task title, notes, priority, and status.');
    }
    if (date && !validDueDate(date)) throw new HttpError(400, 'Enter a valid due date.');
    return transaction(() => {
      const previous = id === null ? null : taskRow(userId, id);
      const { project_id: projectId = previous?.project_id ?? null, repeat = previous?.repeat ?? 'none' } = input;
      if (projectId !== null && (!Number.isSafeInteger(projectId) || !projectById.get(projectId, userId))) {
        throw new HttpError(400, 'Select a project from your account.');
      }
      if (!repeatOptions.includes(repeat)) throw new HttpError(400, 'Select a valid repeat schedule.');
      if (repeat !== 'none' && !date) throw new HttpError(400, 'Set a due date for a recurring task.');
      let day = 0;
      if (repeat === 'monthly') {
        day = previous?.repeat === repeat && previous.due_date === date ? previous.repeat_day : Number(date.slice(-2));
      }
      const status = workflowStatus(input, previous);
      const fields = [title.trim(), notes.trim(), priority, date, Number(status === 'done'), projectId, repeat, day, Number(status === 'in_progress')];
      if (id === null) {
        id = insert.get(userId, ...fields).id;
      } else {
        db.prepare(`
          UPDATE tasks SET title = ?, notes = ?, priority = ?, due_date = ?, completed = ?, project_id = ?, repeat = ?, repeat_day = ?, in_progress = ?
          WHERE id = ? AND user_id = ?
        `).run(...fields, id, userId);
      }
      saveSubtasks(id, input);
      return resultWithNext(userId, id);
    });
  }

  function setTaskStatus(userId, id, input) {
    return transaction(() => {
      const previous = taskRow(userId, id);
      const status = workflowStatus(input, previous);
      db.prepare('UPDATE tasks SET completed = ?, in_progress = ? WHERE id = ? AND user_id = ?')
        .run(Number(status === 'done'), Number(status === 'in_progress'), id, userId);
      return resultWithNext(userId, id);
    });
  }

  function setSubtaskStatus(userId, taskId, id, { completed }) {
    if (typeof completed !== 'boolean') throw new HttpError(400, 'Select a valid status.');
    return transaction(() => {
      taskRow(userId, taskId);
      const change = db.prepare('UPDATE subtasks SET completed = ? WHERE id = ? AND task_id = ?')
        .run(Number(completed), id, taskId);
      if (!change.changes) throw new HttpError(404, 'Subtask not found.');
      return format(byId.get(taskId, userId));
    });
  }

  function deleteTask(userId, id) {
    const { changes } = db.prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?').run(id, userId);
    if (!changes) throw new HttpError(404, 'Task not found.');
    return { ok: true };
  }

  function putProject(userId, { name }, id = null) {
    const value = typeof name === 'string' ? name.trim() : '';
    if (!value || value.length > 60) throw new HttpError(400, 'Project names must be 1–60 characters.');
    return transaction(() => {
      if (id !== null && !projectById.get(id, userId)) throw new HttpError(404, 'Project not found.');
      const duplicate = db.prepare('SELECT id FROM projects WHERE user_id = ? AND name = ?').get(userId, value);
      if (duplicate && duplicate.id !== id) throw new HttpError(409, 'A project already uses this name.');
      return id === null
        ? db.prepare('INSERT INTO projects(user_id, name) VALUES (?, ?) RETURNING id, name').get(userId, value)
        : db.prepare('UPDATE projects SET name = ? WHERE id = ? AND user_id = ? RETURNING id, name').get(value, id, userId);
    });
  }

  function deleteProject(userId, id) {
    const { changes } = db.prepare('DELETE FROM projects WHERE id = ? AND user_id = ?').run(id, userId);
    if (!changes) throw new HttpError(404, 'Project not found.');
    return { ok: true };
  }

  return {
    listTasks: userId => byUser.all(userId).map(format),
    listProjects: userId => db.prepare('SELECT id, name FROM projects WHERE user_id = ? ORDER BY name, id').all(userId),
    putTask, setTaskStatus, setSubtaskStatus, deleteTask, putProject, deleteProject
  };
}
