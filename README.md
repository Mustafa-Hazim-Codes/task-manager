# Taskdesk

Taskdesk is an English-language personal task manager built with React, Node.js, and SQLite. Each account has its own workspace for organizing tasks, projects, and recurring work.

![Taskdesk Kanban board on desktop](docs/taskdesk-desktop.png)

## Portfolio overview

| Layer | Tools and implementation |
| --- | --- |
| Frontend | React and Vite, responsive CSS, and Lucide icons |
| Backend | Node.js HTTP API with cookie-based sessions |
| Database | SQLite with account-scoped queries, versioned migrations, and transactional recurrence |
| Tests | Node.js test runner with an in-memory SQLite database |

The board supports desktop drag and drop. Every card also has a status selector that works with a keyboard or touch input. The dashboard uses a single-column layout on phones.

<details>
<summary>Mobile screenshot</summary>

![Taskdesk task list on a phone](docs/taskdesk-mobile.png)

</details>

## Features

- Create an account, sign in, and sign out.
- Create, edit, complete, reopen, and delete tasks.
- Add notes, choose a priority, and set an optional due date.
- Search titles and notes. Filter by status, overdue tasks, and priority.
- Switch between **List** and **Board**. Drag cards across **To do**, **In progress**, and **Done**, or choose a status from the card's menu.
- Sort by due date, priority, or newest first. Tasks without due dates appear last when sorted by due date.
- View totals for active, in-progress, completed, and overdue tasks.
- Create projects, assign tasks to them, and filter by project. Deleting a project moves its tasks to **No project**.
- Add up to 20 subtasks per task and check them off individually.
- Open **Today & Upcoming** to see active tasks with a due date in three groups: **Overdue**, **Today**, and **Upcoming**. Today follows your device's local date.
- Set a due date and select **Daily**, **Weekly**, or **Monthly** under **Repeat**.

## How repeating tasks work

Completing one occurrence creates its successor from the occurrence's due date. The successor carries over the project and subtask titles, and its subtasks start unchecked. A monthly task due on the 31st uses the last day of shorter months and returns to the 31st when available. To stop the schedule, open the active occurrence and choose **Does not repeat**.

## Run locally

Install Node.js 24 or later, then run these commands from the project directory.

```sh
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and select **Create an account**. A password must have at least 12 characters.

The server creates `data/taskdesk.sqlite` on the first run. The database, local environment files, and build output are excluded by `.gitignore`.

## Upgrade an existing installation

Stop the old server and keep a backup of your SQLite database. Install the new source files in your existing project folder, keeping `data/taskdesk.sqlite` in place (or continue using the same `DATABASE_PATH`). The new server applies the database migration at startup. Existing accounts, tasks, projects, and sessions carry over. Completed tasks appear in **Done** and other existing tasks start in **To do**.

## Run tests

```sh
npm test
```

The tests cover database migration, account isolation, project deletion, and recurring task generation.

## Run a production build

```sh
npm run build
npm start
```

The Node.js server serves both the React build and the API on the same origin. The default bind address is `127.0.0.1`. Set `HOST` or `PORT` to change where it listens, and set `DATABASE_PATH` to choose a different SQLite file. For hosting behind an HTTPS reverse proxy, set `APP_ORIGIN` to the public HTTPS origin, such as `https://tasks.example.com`. This sets the session cookie's Secure flag and validates write requests against that origin. Keep the database on a persistent volume when hosting.

A GitHub repository can host the source code. Running the app requires a Node.js host with writable storage.
