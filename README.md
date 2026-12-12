# Zebra Business Path

Zebra helps Ethiopian entrepreneurs create business plans, feasibility studies, and related business documents. The frontend is React and Vite; the API is Node.js and Express.

## Database setup

Application tables are stored in the local PostgreSQL database and accessed through the authenticated Node API. Supabase remains the identity provider for login/JWT verification and file storage; the frontend no longer queries Supabase tables directly.

Apply the SQL migrations to local PostgreSQL in order: `backend/migrations/001_projects.sql`, then `backend/migrations/002_plain_postgres_schema.sql`. The latter creates the app tables and does not create Supabase Auth/Storage tables, policies, or seed data. Migrations in `supabase/migrations/` are the source history for the Supabase project and should not be run directly against local PostgreSQL.

### Copy existing Supabase app data

The schema migration creates tables but does not copy existing records. The full import of all 21 tables (including private profiles, notifications, and roles) requires `SUPABASE_URL`, a matching `SUPABASE_SERVICE_ROLE_KEY`, and `DATABASE_URL` in the ignored `backend/.env` file. The service-role key is only used by this one-time script and must never be committed or shared.

From `backend`, run a read-only preview first, then apply the import:

```bash
npm run migrate:supabase-data
npm run migrate:supabase-data -- --apply
```

If you do not have a service-role key, `--public-only` imports only publicly readable catalog data (knowledge sectors/documents, health questions, marketplace templates, and experts):

```bash
npm run migrate:supabase-data -- --public-only
npm run migrate:supabase-data -- --public-only --apply
```

Both modes preflight all selected source tables before writing. Imports are paginated and non-destructive: they insert rows that do not already exist and do not delete or update source records. They can be rerun after an interruption. Public-only mode does not migrate private user-owned records.

### Local PostgreSQL in Ubuntu / WSL

Run these commands from Ubuntu/WSL. If PostgreSQL is not installed, install and start it:

```bash
sudo apt update
sudo apt install -y postgresql postgresql-contrib
sudo service postgresql start
```

Create a local database user and database (choose and remember the password when prompted):

```bash
sudo -u postgres createuser --pwprompt zebra_app
sudo -u postgres createdb -O zebra_app zebra_bp
```

Apply the project schema from the repository root:

```bash
psql -h 127.0.0.1 -U zebra_app -d zebra_bp -W \
  -f backend/migrations/001_projects.sql
```

## Configure environment files

Copy the example files if they do not already exist:

```bash
cp frontend/.env.example frontend/.env
cp backend/.env.example backend/.env
```

Edit them with a text editor, for example `nano frontend/.env` and `nano backend/.env`.

In `frontend/.env`, set the Supabase project URL and publishable key. Keep the API URL as:

```env
VITE_API_URL=http://localhost:3001
```

Copy [backend/.env.example](backend/.env.example) to `backend/.env`, then set the PostgreSQL connection and local development options:

```env
DATABASE_URL=postgresql://zebra_app:YOUR_URL_ENCODED_PASSWORD@127.0.0.1:5432/zebra_bp
DATABASE_SSL=false
FRONTEND_URL=http://localhost:8080
PORT=3001
```

Replace the placeholder password with the `zebra_app` password. URL-encode special characters in the password. Also fill in the Supabase and AI/email keys required by the backend features you use. Never commit or share either `.env` file.

PostgreSQL TLS certificate verification is enabled by default. `DATABASE_SSL=false` is for local development only. Do not set `DATABASE_TLS_REJECT_UNAUTHORIZED=false` in deployed environments.

## Install and run

Use Ubuntu/WSL for both dependency installation and development. Do not share `node_modules` between Windows and WSL.

Install dependencies from the repository root:

```bash
cd backend && npm ci
cd ../frontend && npm ci
```

From the repository root, start the backend in one terminal:

```bash
cd backend
npm run dev
```

In a second terminal, from the repository root, start the frontend:

```bash
cd frontend
npm run dev -- --host 0.0.0.0
```

Open [http://localhost:8080](http://localhost:8080). The backend health endpoint is [http://localhost:3001/api/health](http://localhost:3001/api/health).

## Run tests and builds

From the repository root, run the backend checks:

```bash
cd backend
npm test
npm run build
```

Run the frontend checks in a separate terminal:

```bash
cd frontend
npm test
npm run build
```
