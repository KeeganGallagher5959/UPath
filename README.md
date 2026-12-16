# UPath 

Team Atomic 320 Project Repo.

UPath is a web app that helps UMass Amherst students plan travel between their classes. Users import an .ics calendar file (or build a schedule by hand) and see routes between campus locations by walking, biking, or car.  

Tech stack: Next.js 16, React 19, TypeScript, Supabase (PostgreSQL + Auth), Tailwind CSS, MapLibre GL JS, OpenRouteService, Jest. 

## Prerequisites
- [Node.js](https://nodejs.org/) 20.9 or newer (includes npm)

- Access to the team's hosted Supabase development project


No local Supabase server or Docker is needed

## Install

```powershell

git clone https://github.com/KeeganGallagher5959/UPath.git

cd UPath

npm install

```


## Supabase project

Use the team's development project for development. Sign in to the [Supabase Dashboard](https://supabase.com/dashboard) and open the team project. Under **Project Settings → API Keys**, copy:


- The **Project URL** for `NEXT_PUBLIC_SUPABASE_URL`.

- The **anon/public** key (or **publishable** key, if that's what the dashboard provides) for `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

- The **service_role/secret** key for `SUPABASE_SERVICE_ROLE_KEY`. This is a server-only secret; never share it publicly or put it in a `NEXT_PUBLIC_` variable.


If you cannot see the project or its keys, ask a project owner to grant you access. See [Supabase API keys documentation](https://supabase.com/docs/guides/api/api-keys) for details.


## Local app development
Create a `.env.local` file in the project root. Replace each placeholder with the matching value from the dashboard and your OpenRouteService account:


```dotenv
NEXT_PUBLIC_SUPABASE_URL=<project URL>

NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key>

SUPABASE_SERVICE_ROLE_KEY=<service_role key>

ORS_API_KEY=<OpenRouteService API key>
```


- `ORS_API_KEY`: create a free account at [openrouteservice.org](https://openrouteservice.org/dev/#/signup) and copy the key from your dashboard. It is needed for locations and routing.

Keep `.env.local` private; never expose or commit the service role key. Then run the app:

```powershell
npm run dev
```


Open [http://localhost:3000](http://localhost:3000) and log in with an account registered in the configured hosted Supabase project.


Do `Ctrl + C` on its terminal to stop the app.  

## Testing
Unit and API tests:
```powershell
npx jest --testPathIgnorePatterns=integration
```

## Linting
```powershell
npm run lint
```
