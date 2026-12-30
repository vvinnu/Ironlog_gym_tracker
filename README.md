# IronLog — Personal Gym Tracker

IronLog is a mobile-first React and Vite app for Supabase accounts. Log exercises in kg or lbs, resume local or cloud drafts, follow plans and rotations, and review workout history, previous sets, personal records, training volume and body weight trends.

## Local development

Use Node 22.15+ on the 22.x line or a current Node LTS with module hooks. Use the lockfile with `npm ci` when dependency installation is approved. Copy [.env.example](.env.example) to a private local .env and configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY for a development project. Use only a browser-safe publishable or anon key. Never put privileged keys in Vite variables.

- `npm run dev` serves the app on all interfaces. Use a trusted network and open the printed URL under /Ironlog_gym_tracker/.
- `npm test` runs isolated Node tests without a Supabase connection.
- `npm run build` produces dist/. Use `npm run preview` to check the production assets.

Configure Supabase Auth redirect URLs for the actual development and deployed base paths, including password recovery. Keep test accounts and data separate from production.

## Database safety

**Never execute supabase/schema.sql against an existing database.** It describes a fresh installation and drops application tables and data. Never reset a database. For an empty project, review the definitions and separate exercise seed with the owner first. All SQL requires explicit approval. Follow the [incremental migration workflow](supabase/migrations/README.md) and [verification checklist](supabase/verification/README.md) for upgrades.

## Deployment and mobile use

The GitHub Actions workflow builds and deploys to GitHub Pages on pushes to main. Commit, push and deployment each require explicit approval. The production build registers a service worker. Verify launch, updates and recovery on the target device before relying on Home Screen use. Offline operation is limited.

## Project references

- [Architecture](docs/ARCHITECTURE.md) and [coding standards](docs/CODING_STANDARDS.md)
- [QA cases and results](docs/QA.md), [backlog](docs/BACKLOG.md) and [changelog](CHANGELOG.md)
- [Standard and unilateral tracking](docs/UNILATERAL.md) use versioned saves.
- [Production upgrade procedure](supabase/verification/README.md#5-production-upgrade-procedure) lists approval gates and preservation checks.
