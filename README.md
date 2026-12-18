# Vulak Role Generator

Role signup for the Vulak raid. Players rank the roles they're willing to play (with their own character, a shared "bot", or either), and an admin panel manages roles, minimums and submissions.

- `/` is the player signup page.
- `/admin` is the admin panel (password protected).

It runs as one Cloudflare Worker that serves the pages and a small API, with a D1 database for roles and submissions. Everything fits in Cloudflare's free plan.

## Deploy to vulak.gbros.us

You need Node.js 20+ and a Cloudflare account where `gbros.us` is a zone.

```sh
npm install
npx wrangler login                     # opens a browser to sign in to Cloudflare
npx wrangler d1 create vulak-roles     # prints a database_id
```

1. Paste the printed `database_id` into `wrangler.jsonc` (replace `REPLACE_WITH_YOUR_D1_DATABASE_ID`) and commit it. It isn't secret.
2. Create the tables and the starting roles: `npm run db:migrate:remote`
3. Set the admin password: `npx wrangler secret put ADMIN_PASSWORD`
4. Deploy: `npx wrangler deploy`

`wrangler.jsonc` routes the Worker to `vulak.gbros.us` as a custom domain, so Cloudflare creates the DNS record and certificate for you on the first deploy. To try it first on a `*.workers.dev` address, remove the `routes` block.

After that, `npm run deploy` applies any new migrations and redeploys.

### Deploying from GitHub instead

In the Cloudflare dashboard, go to Workers & Pages > Create > Import a repository, pick this repo, and keep the default build settings (deploy command `npx wrangler deploy`). You still need to do steps 1 to 3 above once.

## Run it locally

```sh
npm install
cp .dev.vars.example .dev.vars         # local admin password is "changeme"
npm run db:migrate:local
npm run dev                            # http://localhost:8787
```

## Data

Each submission is stored as:

```json
{
  "player": "Josh",
  "roles": [
    { "rank": 1, "roleId": "cleric", "role": "Cleric", "modes": ["me", "bot"] },
    { "rank": 2, "roleId": "brotheb", "role": "Brotheb", "modes": ["bot"] }
  ],
  "submittedAt": "2026-12-18T05:28:09.119Z",
  "updatedAt": "2026-12-18T05:28:09.119Z"
}
```

`modes` is which ways the player can fill that role: `me` (own character), `bot` (shared character) or both. Players are matched by name (case-insensitive), so submitting again under the same name replaces the earlier entry. The admin panel's "Download JSON" exports all roles and submissions, which is the input for the slotting step later.

## API

| Method | Path | Who | What |
| --- | --- | --- | --- |
| GET | `/api/roles` | anyone | Current roles |
| GET | `/api/submission?player=NAME` | anyone | One player's submission |
| POST | `/api/submit` | anyone | `{player, roles:[{roleId, modes}]}` in preference order |
| GET | `/api/admin/state` | admin | All roles and submissions |
| PUT | `/api/admin/roles` | admin | Replace the role list `{roles:[{id?, name, min, modes}]}` |
| DELETE | `/api/admin/submissions` | admin | Clear every submission |
| DELETE | `/api/admin/submissions/NAME` | admin | Clear one player |

Admin calls send the password in an `X-Admin-Password` header.
