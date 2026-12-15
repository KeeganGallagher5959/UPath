# UPath

Team Atomic 320 Project Repo.

UPath is a web app that helps UMass Amherst students plan travel between their classes. Users import an .ics calendar file (or build a schedule by hand) and see routes between campus locations by walking, bike, bus or car.

Tech stack: Next.js 16, React 19, TypeScript, Supabase (PostgreSQL + Auth), Tailwind CSS, MapLibre GL JS, OpenRouteService, Jest.

## Prerequisites

- [Node.js](https://nodejs.org/) 20.9 or newer (includes npm)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/), installed and running

The Supabase CLI is installed with the project's dev dependencies, so run it with `npx supabase`.

## Install

```powershell
git clone https://github.com/KeeganGallagher5959/UPath.git
cd UPath
npm install
```

## Local Supabase database

Make sure Docker Desktop is running, then start the local Supabase services and apply
the migrations:

```powershell
npx supabase start
npx supabase migration up --local
```
To open local Supabase studio for dashboard, follows the [Development Tools] Studio URL.

To load the mock data (local only, never run it against the remote project), reset the local database. This re-applies the migrations and runs `supabase/seeds/init_seed.sql`:

```powershell
npx supabase db reset
```

Mock accounts (password for all: `password123`):
- mock.alex@umass.edu
- mock.sam@umass.edu
- mock.jordan@umass.edu

To stop the local Supabase services when finished, run:

```powershell
npx supabase stop
```

To add changes to the schema:

```powershell
npx supabase migration new add_desc_here
```

Then add changes only to new sql file.

## Local app dev's server
Make sure a '.env.local' is in project root.

```powershell
NEXT_PUBLIC_SUPABASE_URL=<API URL>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<local anon key>
SUPABASE_SERVICE_ROLE_KEY=<local service_role key>
ORS_API_KEY=<OpenRouteService API key>
```

- Get the first three values by running `npx supabase status -o env` and copying `API_URL`, `ANON_KEY` and `SERVICE_ROLE_KEY`.
- `ORS_API_KEY`: create a free account at [openrouteservice.org](https://openrouteservice.org/dev/#/signup) and copy the key from your dashboard. It is needed for locations and routing.

Start local Supabase, then run:

```powershell
npm run dev
```

Open http://localhost:3000 and log in with one of the mock accounts.

Do `Ctrl + C` on its terminal to stop the app.

## Testing

Unit and API tests (Supabase is mocked, so no database or running app is needed):

```powershell
npx jest --testPathIgnorePatterns=integration
```

Database integration test (needs local Supabase seeded with `npx supabase db reset` and `npm run dev` running in a second terminal):

```powershell
npm run test:profiles
```

## Linting

```powershell
npm run lint
```
