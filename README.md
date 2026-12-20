# Vulak Role Generator

Role signup for the Vulak raid. Players rank the roles they're willing to play (with their own character, a shared "bot", or either), and an admin panel manages roles, minimums and submissions.

- `/` is the player signup page. Players give a toon name for every role they'll play on their own character, and can remove themselves from all roles.
- `/sheet` is the live sheet everyone can refresh: the raid groups in summoning (CoTH) order, who fills each place, and their toon or the bot they've been given. The groups are arranged in the admin Group Editor. Anyone placed in a slot that no group has room for shows under "No group yet".
- `/history` lists stamped sheets. "Stamp sheet" on the sheet page saves who is in every position at that moment; do it once per Vulak. A stamped sheet never changes afterwards. Anyone can stamp; deleting a stamp needs the admin password.
- `/admin` is the admin panel (password protected), split into tabs: Roster, Roles, Submissions, Priority order, Group Editor and Bot Configurator. Each tab has its own link, like `/admin#/priority`.

## How slotting works

The admin panel holds a **priority order**: critical steps (e.g. "Pillar Mage up to 2", "Cleric up to 10"), then every role topped up to its minimum, then extra steps beyond the minimum (e.g. "Cleric up to 13", "DPS, no limit"). That turns into an ordered list of slots: 1st Pillar Mage, 2nd Pillar Mage, 1st DA Monk, 2nd DA Monk, and so on.

On every request the Worker (`src/assign.js`) fills those slots in order. If a slot can only be filled by moving someone who is already placed, it moves them, but it never leaves an earlier slot empty to fill a later one. Then it swaps pairs of players when that gets both of them higher-ranked choices. With ~60 players this takes a couple of milliseconds.

- The signup page shows progress per tier and the next unfilled slots ("Most needed right now").
- The admin panel shows the full roster, who isn't placed, and lets you edit the priority order.

**Priority order templates.** The Priority order tab keeps named priority orders; the one marked In use is the live order. Pressing Use on another makes it live, refigures assignments, and puts the group template of the same name on the sheet (or no groups at all, if there is none yet). Saving the template in use changes the live order straight away. Two templates can't hold the same order or share a name. Steps for roles that no longer exist are skipped when a template is used. Migration 0008 saves the order in place at that point as "Default". Role minimums (filled between the critical steps and the extra ones) are set on the same tab and apply to every template.

**Groups.** The Group Editor has one box per raid group. Positions drag between boxes, and their order in a box is the order they get CoTH'd. "Begins once CoTH'd" names the mage, summoned in another group, who starts a group. Saving the groups puts them on the sheet and saves them as the group template named after the priority template in use. Other group templates can be loaded into the editor or overwritten, and two may hold the same layout. All groups can be removed; then everyone shows under "No group yet". Migration 0011 sets up the first 7 groups and saves them as "Default".

**Mages.** Migration 0012 merged Generic Mage and Safety Mage into one role, Mage (id `generic-mage`), so a bot like Wilhelme can fill either job; the safety mage is a "Safety Mage" tag in the groups. Pillar Mage stays separate. The same migration renames OOS Bard to Bard.

**Bots.** In the admin Bot Configurator, each role can list bot names (a bot can only be in one role). That caps how many players can fill the role as a bot, and each of them is given a specific bot, shown on the sheet. A role with no bot names has no cap, and its bot players show as "name TBD" until an admin types their bot on the Roster tab. Pillar Mage (migration 0006, which replaced the old Brotheb and Policoth roles) has two bots, Brotheb and Policoth: the 1st Pillar Mage slot gets Brotheb and the 2nd gets Policoth. Migration 0004 loads the rest of the bot list. A bot written as "Name (proxy)" is a proxy bot: only players who tick "I can use proxy" on the signup page can be given one, and they get proxy bots first so normal bots stay free for everyone else. A player who ticked both Me and Bot plays their own toon, which leaves the bot for someone who can only play a bot.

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

After that, `npm run deploy` applies any new migrations and redeploys. Run it after pulling changes that add files to `migrations/`.

### Deploying from GitHub instead

In the Cloudflare dashboard, go to Workers & Pages > Create > Import a repository, pick this repo, and keep the default build settings (deploy command `npx wrangler deploy`). You still need to do steps 1 to 3 above once.

## Run it locally

```sh
npm install
cp .dev.vars.example .dev.vars         # local admin password is "changeme"
npm run db:migrate:local
npm run dev                            # http://localhost:8787
npm test                               # unit tests (needs Node 22.13+)
```

## Data

Each submission is stored as:

```json
{
  "player": "Josh",
  "roles": [
    { "rank": 1, "roleId": "cleric", "role": "Cleric", "modes": ["me", "bot"], "toon": "Vill" },
    { "rank": 2, "roleId": "pillar-mage", "role": "Pillar Mage", "modes": ["bot"] }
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
| GET | `/api/stamps` | anyone | Stamped sheets, newest first |
| GET | `/api/stamps/ID` | anyone | One stamped sheet |
| POST | `/api/stamps` | anyone | Stamp the current sheet `{lastId}`, the newest stamp you know of (0 = none); 409 if there is a newer one |
| GET | `/api/needs` | anyone | Tier progress and the next unfilled slots |
| GET | `/api/sheet` | anyone | Every slot with player, toon or bot, plus the groups and the bench |
| GET | `/api/submission?player=NAME` | anyone | One player's submission |
| POST | `/api/submit` | anyone | `{player, proxy, roles:[{roleId, modes, toon}]}` in preference order (`toon` required when `modes` has `me`) |
| DELETE | `/api/submission?player=NAME` | anyone | Withdraw from all roles |
| GET | `/api/admin/state` | admin | Roles, priority steps, groups, templates, submissions and the current assignment |
| POST | `/api/admin/templates` | admin | Save a template `{name, steps}`; 409 if the name or order is already saved |
| PUT | `/api/admin/templates/ID` | admin | Change any of `{name, steps, starred}` (`target` null = no limit); changing the one in use changes the live order |
| DELETE | `/api/admin/templates/ID` | admin | Delete a template |
| POST | `/api/admin/templates/ID/use` | admin | Make a template the live priority order and put its group template on the sheet |
| PUT | `/api/admin/templates/order` | admin | Sort the list `{ids:[...]}` |
| PUT | `/api/admin/groups` | admin | Replace the raid groups `{groups:[{start, places:[{roleId, n, tag, coth}]}]}` (see `src/groups.js`), also saved as the group template of the priority template in use |
| | `/api/admin/group-templates...` | admin | Same calls as `/api/admin/templates` except `use`, with `layout` instead of `steps` |
| PUT | `/api/admin/roles` | admin | Replace the role list `{roles:[{id?, name, modes, bots}]}` (minimums are kept) |
| PUT | `/api/admin/minimums` | admin | Set minimums `{mins:{roleId: n}}` |
| PUT | `/api/admin/bot-name` | admin | Name the bot a player uses in a role without a bot list `{player, roleId, bot}` (blank = TBD) |
| DELETE | `/api/admin/stamps/ID` | admin | Delete a stamped sheet |
| DELETE | `/api/admin/submissions` | admin | Clear every submission |
| DELETE | `/api/admin/submissions/NAME` | admin | Clear one player |

Admin calls send the password in an `X-Admin-Password` header.
