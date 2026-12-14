# SafeShift

Role-based hospital safety demo with a shared Doctor, Guard and Control Room workflow and a separate Evidence Reviewer workspace.

**Live Demo:** https://safe-shift-five.vercel.app/

## Run locally

1. Install Node.js 24 or later.
2. Open the extracted `SafeShift` folder in VS Code.
3. Run `npm run dev` from that folder.
4. Open http://localhost:5173/ and choose an account under **Demo accounts**, then select **Sign in**.

The project uses Node's built-in SQLite for local persistence and requires no npm dependencies. Open separate tabs from the address bar to test different roles with the same local server. Demo data is stored in `data/safeshift.sqlite`.

## Three-press Power demo

Sign in as Doctor. Under **Silent SOS**, press the on-screen **Power** button three times within three seconds. The alert appears in the Guard and Control Room workspaces. The simulation uses the on-screen control. Real device GPS is opt-in.

## Project structure

- `web/` contains the dashboard UI, maps, translations and incident logic.
- `worker/` contains the API and role permissions.
- `drizzle/` contains the SQL migrations.
- `scripts/build.mjs` packages the app as a Worker. Use `npm run build` to generate `dist/server/index.js`.
- `scripts/local-server.mjs` runs the same Worker code through a local Node server.
