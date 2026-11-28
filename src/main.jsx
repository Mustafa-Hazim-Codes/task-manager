import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CalendarClock, Check, CircleCheck, ClipboardList, Folder, GripVertical, LayoutGrid, List, LoaderCircle, Plus, Search } from 'lucide-react';
import './style.css';

async function request(path, method = 'GET', body) {
  const response = await fetch('/api/' + path, {
    method,
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status });
  return data;
}

function Brand() {
  return <div className="brand"><span><Check size={19} strokeWidth={3} aria-hidden="true" /></span> Taskdesk</div>;
}

function Auth({ onSignIn }) {
  const [register, setRegister] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setError('');
    setBusy(true);
    try {
      const { user } = await request(register ? 'register' : 'login', 'POST', fields);
      onSignIn(user);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <aside className="welcome">
        <Brand />
        <div className="welcome-content">
          <div className="welcome-mark"><ClipboardList size={36} aria-hidden="true" /></div>
          <h1>A place for everything you need to do.</h1>
          <p>Bring your tasks, priorities, and deadlines together in one personal workspace.</p>
        </div>
      </aside>
      <section className="auth-pane" aria-labelledby="auth-title">
        <div className="auth-content">
          <h2 id="auth-title">{register ? 'Create your account' : 'Welcome back'}</h2>
          <p>{register ? 'Set up your personal workspace.' : 'Sign in to see your tasks.'}</p>
          <form onSubmit={submit} key={String(register)}>
            {register && <label>Full name<input name="name" autoComplete="name" required maxLength={60} placeholder="Alex Morgan" /></label>}
            <label>Email address<input type="email" name="email" autoComplete="email" required maxLength={254} placeholder="you@example.com" /></label>
            <label>Password<input type="password" name="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 12 : undefined} maxLength={128} aria-describedby={register ? 'password-hint' : undefined} /></label>
            {register && <p className="field-hint" id="password-hint">Use at least 12 characters.</p>}
            {error && <p className="error" role="alert">{error}</p>}
            <button className="primary" disabled={busy}>{register ? 'Create account' : 'Sign in'}</button>
          </form>
          <div className="auth-switch">
            {register ? 'Already have an account?' : 'New to Taskdesk?'}
            <button className="link" disabled={busy} onClick={() => { setRegister(!register); setError(''); }}>
              {register ? 'Sign in' : 'Create an account'}
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}

const priorities = ['low', 'medium', 'high'];
const defaultTask = { title: '', notes: '', priority: 'medium', due_date: '', status: 'todo', project_id: null, repeat: 'none', subtasks: [] };
const workflow = { todo: 'To do', in_progress: 'In progress', done: 'Done' };
const priorityRank = { high: 0, medium: 1, low: 2 };
const byDueDate = (a, b) => (a.due_date || '9999-99-99').localeCompare(b.due_date || '9999-99-99');
const schedules = { none: 'Does not repeat', daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' };
const dateFormat = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

function formatDueDate(date) {
  return dateFormat.format(new Date(date + 'T00:00:00Z'));
}

function todayKey() {
  const now = new Date();
  return [String(now.getFullYear()).padStart(4, '0'), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}

function TaskDialog({ mode, task, projects, onDismiss, onSave, onDelete }) {
  const dialog = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const deleting = mode === 'delete';
  const [repeat, setRepeat] = useState(task.repeat);
  const [subtasks, setSubtasks] = useState(() => task.subtasks.map(item => ({ ...item, key: 'saved-' + item.id })));
  const nextKey = useRef(0);

  useEffect(() => { dialog.current.showModal(); }, []);

  async function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      if (deleting) await onDelete(task);
      else await onSave({
        ...task,
        ...fields,
        project_id: fields.project_id ? Number(fields.project_id) : null,
        completed: fields.status === 'done',
        subtasks: subtasks.map(({ id, title }) => ({ id, title })),
        removed_subtask_ids: task.subtasks.filter(item => !subtasks.some(draft => draft.id === item.id)).map(item => item.id),
      });
    } catch (error) {
      setError(error.message);
      setBusy(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="dialog-title" onCancel={(event) => { event.preventDefault(); if (!busy) onDismiss(); }}>
    <div className="dialog-head">
      <h2 id="dialog-title">{deleting ? 'Delete task?' : task.id ? 'Edit task' : 'New task'}</h2>
      <button className="icon-button" aria-label="Close dialog" onClick={onDismiss} disabled={busy}>×</button>
    </div>
    <form onSubmit={submit}>
      {deleting
        ? <p className="muted">“{task.title}” will be permanently deleted.</p>
        : <>
          <label>Task title<input name="title" autoFocus defaultValue={task.title} maxLength={120} pattern=".*\S.*" required placeholder="What needs to be done?" /></label>
          <label>Notes<textarea name="notes" defaultValue={task.notes} maxLength={2000} rows={3} placeholder="Add details (optional)" /></label>
          <div className="form-row">
            <div className="form-field"><label htmlFor="task-priority">Priority</label><select id="task-priority" name="priority" defaultValue={task.priority}>{priorities.map(p => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}</select></div>
            <label>Due date<input type="date" name="due_date" required={repeat !== 'none'} defaultValue={task.due_date} min="0001-01-01" max="9999-12-31" /></label>
          </div>
          <div className="form-row">
            <div className="form-field">
              <label htmlFor="task-project">Project</label>
              <select id="task-project" name="project_id" defaultValue={task.project_id ?? ''}>
                <option value="">No project</option>
                {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="task-repeat">Repeat</label>
              <select id="task-repeat" name="repeat" value={repeat} onChange={event => setRepeat(event.target.value)}>
                {Object.entries(schedules).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </div>
          </div>
          {repeat !== 'none' && <p className="field-hint">Completing this task creates the next occurrence based on its due date.</p>}
          <div className="form-field"><label htmlFor="task-status">Status</label><select id="task-status" name="status" defaultValue={task.status}><StatusOptions /></select></div>
          <fieldset className="subtask-editor">
            <legend>Subtasks</legend>
            {subtasks.map((item, index) => <div key={item.key} className="subtask-entry">
              <input aria-label={'Subtask ' + (index + 1)} placeholder="Subtask title" value={item.title} required maxLength={120} pattern=".*\S.*"
                onChange={event => {
                  const title = event.target.value;
                  setSubtasks(current => current.map(draft => draft.key === item.key ? { ...draft, title } : draft));
                }} />
              <button type="button" className="icon-button" aria-label={'Remove subtask ' + (index + 1)}
                onClick={() => setSubtasks(current => current.filter(draft => draft.key !== item.key))}>×</button>
            </div>)}
            <button type="button" className="link" disabled={subtasks.length >= 20} onClick={() => {
              const key = 'new-' + nextKey.current++;
              setSubtasks(current => [...current, { key, title: '' }]);
            }}>+ Add subtask</button>
          </fieldset>
        </>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button className="secondary" type="button" disabled={busy} onClick={onDismiss}>Cancel</button>
        <button className={deleting ? 'danger' : 'primary'} disabled={busy}>{deleting ? 'Delete task' : 'Save task'}</button>
      </div>
    </form>
  </dialog>;
}

function ProjectDialog({ project, deleting, onDismiss, onSave, onDelete }) {
  const dialog = useRef(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { dialog.current.showModal(); }, []);

  async function submit(event) {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get('name');
    setBusy(true);
    setError('');
    try {
      if (deleting) await onDelete(project);
      else await onSave(project, name);
    } catch (error) {
      setError(error.message);
      setBusy(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="project-dialog-title" onCancel={event => { event.preventDefault(); if (!busy) onDismiss(); }}>
    <div className="dialog-head">
      <h2 id="project-dialog-title">{deleting ? 'Delete project?' : project ? 'Rename project' : 'New project'}</h2>
      <button className="icon-button" aria-label="Close dialog" onClick={onDismiss} disabled={busy}>×</button>
    </div>
    <form onSubmit={submit}>
      {deleting
        ? <p className="muted">Tasks in “{project.name}” will move to No project.</p>
        : <label>Project name<input name="name" autoFocus defaultValue={project?.name} maxLength={60} pattern=".*\S.*" required /></label>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button className="secondary" type="button" disabled={busy} onClick={onDismiss}>Cancel</button>
        <button className={deleting ? 'danger' : 'primary'} disabled={busy}>{deleting ? 'Delete project' : 'Save project'}</button>
      </div>
    </form>
  </dialog>;
}

function StatusOptions() {
  return Object.entries(workflow).map(([value, label]) => <option key={value} value={value}>{label}</option>);
}

function TaskList({ tasks, today, projectNames, changing, onToggle, onEdit, onDelete, onMove, onDrag, onDragEnd }) {
  return <ul className="tasks">{tasks.map(task => {
    const overdue = !task.completed && task.due_date && task.due_date < today;
    const project = projectNames.get(task.project_id);
    return (
      <li className="task" key={task.id}>
        <input className="check" type="checkbox" checked={Boolean(task.completed)} aria-label={task.completed ? 'Reopen ' + task.title : 'Complete ' + task.title} onChange={() => onToggle(task)} disabled={changing !== null} />
        <div className="task-content">
          <div className="task-title">
            <h3 className={task.completed ? 'is-complete' : undefined}>{task.title}</h3>
            {onDrag && <span className="drag-handle" aria-hidden="true" title="Drag to move"
              draggable={changing === null} onDragStart={event => onDrag(event, task)} onDragEnd={onDragEnd}><GripVertical size={19} aria-hidden="true" /></span>}
          </div>
          {task.notes && <p>{task.notes}</p>}
          <div className="task-meta">
            <span className={'priority ' + task.priority}>{task.priority} priority</span>
            {task.due_date && <time className={overdue ? 'late' : undefined} dateTime={task.due_date}>{overdue ? 'Overdue · ' : 'Due '}{formatDueDate(task.due_date)}</time>}
            {task.repeat !== 'none' && <span className="task-tag">Repeats {task.repeat}</span>}
            {project && <span className="task-tag">{project}</span>}
            {!onMove && task.status === 'in_progress' && <span className="task-tag workflow-tag">In progress</span>}
          </div>
          {task.subtasks.length > 0 && <details className="subtasks">
            <summary>{task.subtasks.filter(item => item.completed).length} of {task.subtasks.length} subtasks complete</summary>
            <ul>{task.subtasks.map(item => <li key={item.id}>
              <label><input className="check" type="checkbox" checked={Boolean(item.completed)} disabled={changing !== null} onChange={() => onToggle(task, item)} />
                <span className={item.completed ? 'is-complete' : undefined}>{item.title}</span>
              </label>
            </li>)}</ul>
          </details>}
        </div>
        <div className="task-actions">
          {onMove && <select className="move-task" aria-label={'Move ' + task.title} value={task.status} disabled={changing !== null}
            onChange={event => onMove(task, event.target.value)}><StatusOptions /></select>}
          <button className="link" aria-label={'Edit ' + task.title} disabled={changing !== null} onClick={() => onEdit(task)}>Edit</button>
          <button className="link delete" aria-label={'Delete ' + task.title} disabled={changing !== null} onClick={() => onDelete(task)}>Delete</button>
        </div>
      </li>
    );
  })}</ul>;
}

function Kanban({ tasks, renderTaskList, onMove, changing }) {
  const draggedTask = useRef(null);
  const [target, setTarget] = useState(null);

  function startDrag(event, task) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', task.title);
    draggedTask.current = task;
  }

  function endDrag() {
    draggedTask.current = null;
    setTarget(null);
  }

  return <div className="kanban">
    {Object.entries(workflow).map(([status, label]) => {
      const cards = tasks.filter(task => task.status === status);
      const canDrop = () => draggedTask.current && changing === null && draggedTask.current.status !== status;
      return <section key={status} aria-label={label}
        className={'kanban-column ' + status + (target === status ? ' drop-target' : '')}
        onDragOver={event => {
          if (!canDrop()) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          setTarget(status);
        }}
        onDragLeave={event => {
          if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setTarget(current => current === status ? null : current);
        }}
        onDrop={event => {
          if (!canDrop()) return;
          event.preventDefault();
          const task = draggedTask.current;
          endDrag();
          void onMove(task, status);
        }}>
        <h2>{label} <span>{cards.length}</span></h2>
        {cards.length ? renderTaskList(cards, { onMove, onDrag: startDrag, onDragEnd: endDrag })
          : <p className="kanban-empty">No tasks</p>}
      </section>;
    })}
  </div>;
}

function Dashboard({ user, onSignOut }) {
  const [tasks, setTasks] = useState([]);
  const [projects, setProjects] = useState([]);
  const [projectFilter, setProjectFilter] = useState('all');
  const [today, setToday] = useState(todayKey);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [status, setStatus] = useState('All tasks');
  const [view, setView] = useState('list');
  const [sort, setSort] = useState('default');
  const [priority, setPriority] = useState('any');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState(null);
  const [changing, setChanging] = useState(null);
  const [signingOut, setSigningOut] = useState(false);

  async function load() {
    setLoading(true);
    setLoadError('');
    try {
      const [list, projectList] = await Promise.all([request('tasks'), request('projects')]);
      setTasks(list);
      setProjects(projectList);
    } catch (error) {
      if (error.status === 401) onSignOut();
      else setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    const timer = setInterval(() => setToday(todayKey()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const projectNames = new Map(projects.map(project => [project.id, project.name]));
  const selectedProject = projects.find(project => String(project.id) === projectFilter);
  const projectTasks = projectFilter === 'all'
    ? tasks
    : tasks.filter(task => (task.project_id === null ? 'none' : String(task.project_id)) === projectFilter);
  const isBoard = view === 'board';
  const agenda = !isBoard && status === 'Today & Upcoming';
  const overdue = (task) => !task.completed && task.due_date && task.due_date < today;
  const scheduled = task => !task.completed && Boolean(task.due_date);
  const completed = projectTasks.filter(task => task.completed).length;
  const overdueCount = projectTasks.filter(overdue).length;
  const counts = {
    'All tasks': projectTasks.length,
    'Today & Upcoming': projectTasks.filter(scheduled).length,
    Active: projectTasks.length - completed,
    Completed: completed,
    Overdue: overdueCount,
  };
  const query = search.trim().toLowerCase();
  const visible = projectTasks.filter(task => {
    if (agenda && !scheduled(task)) return false;
    if (!isBoard && status === 'Active' && task.completed) return false;
    if (!isBoard && status === 'Completed' && !task.completed) return false;
    if (!isBoard && status === 'Overdue' && !overdue(task)) return false;
    if (priority !== 'any' && priority !== task.priority) return false;
    return !query || [task.title, task.notes, ...task.subtasks.map(item => item.title)].some(text => text.toLowerCase().includes(query));
  });
  const sorted = visible.toSorted((a, b) => {
    if (sort === 'priority') return priorityRank[a.priority] - priorityRank[b.priority] || byDueDate(a, b) || b.id - a.id;
    if (sort === 'due' || (agenda && sort === 'default')) return byDueDate(a, b) || b.id - a.id;
    return b.id - a.id;
  });
  const agendaTasks = agenda ? sorted : [];
  const agendaGroups = [
    ['Overdue', agendaTasks.filter(overdue)],
    ['Today', agendaTasks.filter(task => task.due_date === today)],
    ['Upcoming', agendaTasks.filter(task => task.due_date > today)],
  ];

  function applyTask({ next_task: next, ...updated }) {
    setTasks(current => {
      const items = current.some(task => task.id === updated.id)
        ? current.map(task => task.id === updated.id ? updated : task)
        : [updated, ...current];
      return next ? [next, ...items] : items;
    });
    return next;
  }

  async function save(task) {
    const updated = await request(task.id ? 'tasks/' + task.id : 'tasks', task.id ? 'PUT' : 'POST', task);
    const next = applyTask(updated);
    if (next) return 'Next occurrence scheduled for ' + formatDueDate(next.due_date) + '.';
    return task.id ? 'Task updated.' : 'Task added.';
  }

  function toggle(task, subtask) {
    if (subtask) {
      const completed = !subtask.completed;
      return changeStatus(task, '/subtasks/' + subtask.id, { completed }, completed ? 'Subtask completed.' : 'Subtask reopened.');
    }
    return moveTask(task, task.completed ? 'todo' : 'done');
  }

  function moveTask(task, status) {
    if (status === task.status) return;
    return changeStatus(task, '', { status }, 'Task moved to ' + workflow[status] + '.');
  }

  async function changeStatus(task, suffix, data, message) {
    if (changing !== null) return;
    setChanging(task.id);
    setError('');
    setNotice('');
    try {
      const next = applyTask(await request('tasks/' + task.id + suffix, 'PATCH', data));
      setNotice(next
        ? 'Next occurrence scheduled for ' + formatDueDate(next.due_date) + '.'
        : message);
    } catch (error) {
      if (error.status === 401) onSignOut();
      else setError(error.message);
    } finally {
      setChanging(null);
    }
  }

  async function finish(action, message) {
    try {
      const result = await action();
      setNotice(result || message);
      setDialog(null);
    } catch (error) {
      if (error.status === 401) onSignOut();
      throw error;
    }
  }

  async function saveProject(project, name) {
    const saved = await request(project ? 'projects/' + project.id : 'projects', project ? 'PUT' : 'POST', { name });
    setProjects(current => [...current.filter(item => item.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
    setProjectFilter(String(saved.id));
    return project ? 'Project renamed.' : 'Project created.';
  }

  async function deleteProject(project) {
    await request('projects/' + project.id, 'DELETE');
    setProjects(current => current.filter(item => item.id !== project.id));
    setTasks(current => current.map(task => task.project_id === project.id ? { ...task, project_id: null } : task));
    setProjectFilter('all');
  }

  function renderTaskList(list, boardOptions) {
    return <TaskList tasks={list} today={today} projectNames={projectNames} changing={changing} {...boardOptions}
      onToggle={toggle}
      onEdit={task => setDialog({ mode: 'save', task })}
      onDelete={task => setDialog({ mode: 'delete', task })} />;
  }

  async function signOut() {
    setSigningOut(true);
    setError('');
    try {
      await request('logout', 'POST');
      onSignOut();
    } catch (error) {
      setError(error.message);
      setSigningOut(false);
    }
  }

  const stats = [
    { label: 'Active tasks', count: counts.Active, Icon: ClipboardList, tone: 'accent' },
    { label: 'In progress', count: projectTasks.filter(task => task.status === 'in_progress').length, Icon: LoaderCircle, tone: 'blue' },
    { label: 'Completed', count: completed, Icon: CircleCheck, tone: 'green' },
    { label: 'Overdue', count: overdueCount, Icon: CalendarClock, tone: 'red' },
  ];

  return <>
    <a className="skip-link" href="#main-content">Skip to tasks</a>
    <header className="topbar"><div className="topbar-inner">
      <Brand />
      <div className="profile"><span className="avatar" aria-hidden="true">{Array.from(user.name)[0].toLocaleUpperCase()}</span><span className="profile-name">{user.name}</span><button className="secondary" onClick={signOut} disabled={signingOut}>Sign out</button></div>
    </div></header>
    <div className="workspace">
      {!loading && !loadError && <aside className="project-bar" aria-label="Project management">
        <div className="project-picker">
          <label htmlFor="project-filter"><Folder size={16} aria-hidden="true" /> Projects</label>
          <select id="project-filter" value={projectFilter} onChange={event => setProjectFilter(event.target.value)}>
            <option value="all">All projects</option>
            <option value="none">No project</option>
            {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
        </div>
        <div className="project-actions">
          <button className="secondary" disabled={changing !== null} onClick={() => setDialog({ mode: 'project' })}><Plus size={15} aria-hidden="true" /> New project</button>
          {selectedProject && <>
            <button className="link" disabled={changing !== null} onClick={() => setDialog({ mode: 'project', project: selectedProject })}>Rename project</button>
            <button className="link delete" disabled={changing !== null} onClick={() => setDialog({ mode: 'project-delete', project: selectedProject })}>Delete project</button>
          </>}
        </div>
      </aside>}
    <main id="main-content" tabIndex={-1} className="dashboard">
      <div className="heading">
        <div><h1>My tasks</h1><p>{selectedProject?.name ?? (projectFilter === 'none' ? 'No project' : 'All projects')}</p></div>
        <button className="primary with-icon" disabled={loading || Boolean(loadError) || changing !== null} onClick={() => setDialog({ mode: 'save', task: { ...defaultTask, project_id: selectedProject?.id ?? null, due_date: agenda ? today : '' } })}><Plus size={18} aria-hidden="true" /> New task</button>
      </div>
      {!loading && !loadError && <div className="stats">
        {stats.map(({ label, count, Icon, tone }) => <div key={label} className="stat">
          <span className={'stat-icon ' + tone}><Icon size={18} aria-hidden="true" /></span>
          <span className="stat-label">{label}</span><strong>{count}</strong>
        </div>)}
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
      <p className={notice.startsWith('Next occurrence') ? 'notice' : 'sr-only'} role="status">{notice}</p>
      <section className="board" aria-label={isBoard ? "Kanban board" : "Task list"}>
        {loading ? <p className="empty" role="status">Loading tasks…</p> : loadError
          ? <div className="empty"><p role="alert">{loadError}</p><button className="secondary" onClick={load}>Try again</button></div>
          : <>
            <div className="view-bar">
              <div className="view-switch" role="group" aria-label="Task view">
                <button type="button" aria-pressed={!isBoard} onClick={() => setView('list')}><List size={16} aria-hidden="true" /> List</button>
                <button type="button" aria-pressed={isBoard} onClick={() => setView('board')}><LayoutGrid size={15} aria-hidden="true" /> Board</button>
              </div>
              <div className="sort-picker">
                <label htmlFor="task-sort">Sort by</label>
                <select id="task-sort" value={sort} onChange={event => setSort(event.target.value)}>
                  <option value="default">Default</option>
                  <option value="newest">Newest</option>
                  <option value="due">Due date</option>
                  <option value="priority">Priority</option>
                </select>
              </div>
            </div>
            <div className="filters">
              {!isBoard && <div className="statuses" role="group" aria-label="Filter by status">
                {Object.entries(counts).map(([name, count]) => <button key={name} aria-pressed={status === name} onClick={() => setStatus(name)}>{name} <span>{count}</span></button>)}
              </div>}
              <div className="search">
                <div className="search-field">
                  <Search size={15} aria-hidden="true" />
                  <input type="search" aria-label="Search tasks" placeholder="Search tasks" value={search} onChange={event => setSearch(event.target.value)} />
                </div>
                <select aria-label="Filter by priority" value={priority} onChange={event => setPriority(event.target.value)}>
                  <option value="any">Any priority</option>
                  {priorities.map(p => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}
                </select>
              </div>
            </div>
            {isBoard ? <Kanban tasks={sorted} renderTaskList={renderTaskList} onMove={moveTask} changing={changing} />
              : sorted.length ? (agenda
              ? agendaGroups.filter(([, items]) => items.length).map(([label, items]) => <section className="agenda-group" key={label}>
                  <h2>{label}</h2>
                  {renderTaskList(items)}
                </section>)
              : renderTaskList(sorted)
            ) : <div className="empty">
              <span className="empty-mark"><ClipboardList size={22} aria-hidden="true" /></span>
              <h2>{agenda ? 'No scheduled tasks' : projectTasks.length ? 'No matching tasks' : 'No tasks yet'}</h2>
              <p>{agenda ? 'Active tasks with a due date appear here.' : projectTasks.length ? 'Try changing your search or filters.' : 'Add a task to get started.'}</p>
            </div>}
          </>}
      </section>
    </main>
    </div>
    {dialog && (dialog.mode.startsWith('project')
      ? <ProjectDialog project={dialog.project} deleting={dialog.mode === 'project-delete'} onDismiss={() => setDialog(null)}
          onSave={(project, name) => finish(() => saveProject(project, name))}
          onDelete={project => finish(() => deleteProject(project), 'Project deleted.')} />
      : <TaskDialog {...dialog} projects={projects} onDismiss={() => setDialog(null)}
      onSave={task => finish(() => save(task))}
      onDelete={task => finish(async () => {
        await request('tasks/' + task.id, 'DELETE');
        setTasks(current => current.filter(item => item.id !== task.id));
      }, 'Task deleted.')} />)}
  </>;
}

function App() {
  const [session, setSession] = useState({ loading: true, user: null, error: '' });
  function signIn(user) { setSession({ loading: false, user, error: '' }); }

  async function loadSession() {
    setSession({ loading: true, user: null, error: '' });
    try {
      const { user } = await request('session');
      signIn(user);
    } catch (error) {
      setSession({ loading: false, user: null, error: error.message });
    }
  }

  useEffect(() => { void loadSession(); }, []);

  if (session.loading) return <main className="empty" role="status">Loading Taskdesk…</main>;
  if (session.error) return <main className="empty"><p role="alert">{session.error}</p><button className="primary" onClick={loadSession}>Try again</button></main>;
  if (session.user) return <Dashboard key={session.user.id} user={session.user} onSignOut={() => signIn(null)} />;
  return <Auth onSignIn={signIn} />;
}

createRoot(document.getElementById('root')).render(<App />);
