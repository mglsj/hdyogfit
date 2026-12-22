// Stands in for Google sign-in on this computer: a page listing everyone in the local database
// (accounts, teachers, parents and members), where one tap signs in as them. It speaks just enough OAuth for Better Auth, so the app's own
// sign-in code and rules are the ones being used. Started with the dev and preview servers by
// vite.config.ts; it is never part of the build.
import { createHash, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { neon, neonConfig } from '@neondatabase/serverless';
import { localSignInUrl } from '../src/lib/server/local-sign-in-url.ts';
import { localProxyUrl } from './local-db.ts';

type Person = { sub: string; email: string; name: string };
type Listed = { key: string; group: string; email: string; name: string; note: string };

/** Kept on the process, so a restarting dev server replaces its page instead of adding one. */
const running = ((globalThis as { localSignIn?: Map<string, Server> }).localSignIn ??= new Map());

/** People given a login here, only so they can be picked; the app would need an invitation. */
const MADE_UP = '@pick.hdyogfit.test';

const STRANGER = { email: 'stranger@hdyogfit.test', name: 'Someone who isn’t invited' };

export async function serveLocalSignIn(databaseUrl: string | undefined, origin: string) {
	const proxy = databaseUrl && localProxyUrl(databaseUrl);
	if (!proxy) return;
	const address = new URL(localSignInUrl(origin));
	const callback = `${origin}/api/auth/callback/local`;
	neonConfig.fetchEndpoint = `${proxy}/sql`;
	const sql = neon(databaseUrl);
	/** One entry per saved email, or per name and number for a parent without one. */
	const guardianKey = sql.unsafe(`coalesce(lower(g.email), lower(g.name) || ':' || g.phone)`);
	/** People picked and not yet handed to the app, by one-time code and then by token. */
	const picked = new Map<string, Person>();

	async function everyone(): Promise<Listed[]> {
		const people = await sql`
			select 'user:' || u.id as key, u.email, coalesce(p.display_name, u.name) as name,
				'Accounts' as "group", concat_ws(' · ', case when p.superadmin then 'superadmin' else p.role end, u.email,
					case when p.active then null else 'switched off' end) as note
			from "user" u left join user_profile p on p.user_id = u.id
			where u.email not like ${'%' + MADE_UP}
			union all
			select 'invite:' || email, email, display_name, 'Accounts',
				role || ' · ' || email || ' · invited, not signed in yet'
			from invitation where accepted_at is null and revoked_at is null
			union all
			select 'teacher:' || id, '', 'Teacher of ' || name, 'Teachers', 'makes them this batch’s teacher'
			from batch where instructor_user_id is null or instructor_user_id in (
				select id from "user" where email like ${'%' + MADE_UP}
			)
			union all
			select 'guardian:' || ${guardianKey}, coalesce(max(lower(g.email)), ''),
				max(g.name), 'Parents', 'parent of ' || string_agg(kid.full_name, ', ' order by kid.full_name)
			from member_guardian g join member kid on kid.id = g.member_id
			where g.guardian_member_id is null and kid.category = 'junior'
			group by ${guardianKey}
			union all
			select 'member:' || id, coalesce(lower(email), ''), full_name, 'Members',
				case category when 'junior' then 'kid' else 'adult' end || ' · ' || status
			from member
			order by "group", name`;
		return [
			...(people as Listed[]),
			{
				...STRANGER,
				key: 'stranger',
				group: 'Accounts',
				note: `${STRANGER.email} · to see them turned away`
			}
		];
	}

	/** Who the app is told has signed in. */
	async function personFor(key: string): Promise<Person | undefined> {
		const found = (await everyone()).find((p) => p.key === key);
		if (!found) return;
		const { email, name } = found;
		const [kind, target] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
		let id = target;
		if (kind !== 'user') {
			// The app lets these in by itself: an invitation, or an email saved in the studio's records.
			const [known] = email
				? await sql`select id from "user" where lower(email) = lower(${email})`
				: [];
			if (!known && (email || key === 'stranger')) return { sub: key + email, email, name };
			id = known?.id ?? (await madeUpLogin(kind, target, name));
		}
		// The app knows people by the account they first signed in with; give them one here.
		await sql`
			insert into account (account_id, provider_id, user_id, updated_at)
			select ${id}, 'local', ${id}::uuid, now()
			where not exists (
				select 1 from account where user_id = ${id}::uuid and provider_id = 'local'
			)`;
		const [account] = await sql`
			select a.account_id, u.email from account a join "user" u on u.id = a.user_id
			where a.user_id = ${id}::uuid and a.provider_id = 'local'`;
		return { sub: account.account_id, email: account.email, name };
	}

	/** A login for someone the app has no email for: a teacher, a parent or a member. */
	async function madeUpLogin(kind: string, target: string, name: string): Promise<string> {
		const key = `${kind}:${target}`;
		const email = createHash('sha256').update(key).digest('hex').slice(0, 16) + MADE_UP;
		const [{ id }] = await sql`
			insert into "user" (name, email, email_verified) values (${name}, ${email}, true)
			on conflict (email) do update set name = excluded.name returning id`;
		await sql`
			insert into user_profile (user_id, role, display_name, locale)
			values (${id}, ${kind === 'teacher' ? 'instructor' : 'client'}, ${name}, 'en')
			on conflict do nothing`;
		if (kind === 'teacher') {
			await sql`update batch set instructor_user_id = ${id} where id = ${target}::uuid`;
		} else {
			// Exactly the people they are linked to now, not whoever they were linked to last time.
			await sql`
				with linked as (
					select m.id from member m
					where 'member:' || m.id = ${key} or exists (
						select 1 from member_guardian g
						where g.member_id = m.id and m.category = 'junior' and ${key} in (
							'guardian:' || ${guardianKey}, 'member:' || g.guardian_member_id
						)
					)
				), gone as (
					delete from member_grant
					where user_id = ${id}::uuid and member_id not in (select id from linked)
				)
				insert into member_grant (user_id, member_id)
				select ${id}::uuid, id from linked
				on conflict do nothing`;
		}
		return id;
	}

	const server = createServer(async (request, response) => {
		const url = new URL(request.url ?? '/', address);
		const send = (status: number, type: string, body: string) =>
			response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
		const json = (body: unknown) => send(200, 'application/json', JSON.stringify(body));
		try {
			// Other websites must not reach this through a name of their own.
			if (request.headers.host !== address.host) return send(403, 'text/plain', 'Forbidden');
			const route = `${request.method} ${url.pathname}`;

			if (route === 'GET /auth') return send(200, 'text/html', page(await everyone(), url.search));
			if (route === 'POST /auth') {
				if (url.searchParams.get('redirect_uri') !== callback) {
					return send(400, 'text/plain', `This page only signs in to ${origin}`);
				}
				const person = await personFor((await form(request)).get('person') ?? '');
				if (!person) return send(400, 'text/plain', 'That person is no longer in the database');
				const code = randomUUID();
				picked.set(code, person);
				const back = new URL(callback);
				back.searchParams.set('code', code);
				back.searchParams.set('state', url.searchParams.get('state') ?? '');
				return response.writeHead(303, { location: back.href }).end();
			}
			if (route === 'POST /token') {
				const person = take((await form(request)).get('code'));
				if (!person) return send(400, 'application/json', '{"error":"invalid_grant"}');
				const token = randomUUID();
				picked.set(token, person);
				return json({ access_token: token, token_type: 'Bearer', expires_in: 60 });
			}
			if (route === 'GET /userinfo') {
				const person = take(request.headers.authorization?.replace(/^Bearer /, ''));
				if (!person) return send(401, 'application/json', '{"error":"invalid_token"}');
				return json({ ...person, email_verified: true });
			}
			send(404, 'text/plain', 'Not found');
		} catch (error) {
			console.error('Local sign-in failed', error);
			send(
				500,
				'text/plain',
				'Local sign-in failed. Is the database running? docker compose up -d'
			);
		}
	});

	function take(key: string | null | undefined) {
		const person = picked.get(key ?? '');
		picked.delete(key ?? '');
		return person;
	}

	const before = running.get(address.host);
	if (before) {
		before.closeAllConnections();
		await new Promise((done) => before.close(done));
	}
	await new Promise<void>((done, failed) => {
		server.once('error', failed);
		server.listen(Number(address.port), address.hostname, done);
	});
	// It doesn't keep the process running by itself.
	server.unref();
	running.set(address.host, server);
}

async function form(request: IncomingMessage) {
	let body = '';
	for await (const chunk of request) body += chunk;
	return new URLSearchParams(body);
}

const escape = (text: string) =>
	text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

const button = (p: Listed) =>
	`<button name="person" value="${escape(p.key)}"><b>${escape(p.name)}</b>
<small>${escape(p.note)}</small></button>`;

const page = (people: Listed[], search: string) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in as…</title>
<style>
	:root { color-scheme: light dark; font: 16px/1.4 system-ui, sans-serif }
	body { max-width: 28rem; margin: 0 auto; padding: 1.5rem }
	h2 { font-size: 1rem; margin: 1.5rem 0 0 }
	button { display: block; width: 100%; margin: .5rem 0; padding: .75rem 1rem; text-align: start;
		font: inherit; border: 1px solid #8886; border-radius: .75rem; background: none; cursor: pointer }
	[hidden] { display: none }
	button:hover, button:focus-visible { background: #8882 }
	input { width: 100%; box-sizing: border-box; padding: .75rem 1rem; font: inherit;
		border: 1px solid #8886; border-radius: .75rem }
	small { display: block; opacity: .7; overflow-wrap: anywhere }
</style>
<h1>Sign in as…</h1>
<p>Everyone in the local database. This page exists only on this computer.</p>
<input type="search" aria-label="Search" placeholder="Search by name" autocomplete="off">
<form method="post" action="/auth${escape(search)}">
${['Accounts', 'Teachers', 'Parents', 'Members']
	.map((group) => {
		const listed = people.filter((p) => p.group === group);
		return listed.length
			? `<section><h2>${group}</h2>${listed.map(button).join('\n')}</section>`
			: '';
	})
	.join('\n')}
</form>
<script>
	const search = document.querySelector('input');
	search.oninput = () => {
		const text = search.value.trim().toLowerCase();
		for (const section of document.querySelectorAll('section')) {
			const buttons = [...section.querySelectorAll('button')];
			for (const b of buttons) b.hidden = !b.textContent.toLowerCase().includes(text);
			section.hidden = buttons.every((b) => b.hidden);
		}
	};
	search.oninput();
</script>
</html>`;
