import { expect, test } from '@playwright/test';
import { addMember, e2eDatabase, mainNav, signIn, choose } from './fixtures';

/** A Monday well before today, when both batches had a class. */
const PAST = '2026-05-04';

test('a teacher sees their batch’s people, past classes, and their own attendance and pay', async ({
	browser
}, info) => {
	const name = `Pupil Pia ${info.project.name}`;
	const elsewhere = `Morning Mia ${info.project.name}`;
	const id = await addMember(name, 'Evening');
	const otherId = await addMember(elsewhere, 'Morning');
	const { eq, and } = await import('drizzle-orm');
	const tables = await import('../src/lib/server/db/schema');
	const { db } = await e2eDatabase();

	const teacher = await (await browser.newContext()).newPage();
	await signIn(teacher, 'instructor');
	const [tara] = await db
		.select()
		.from(tables.userProfile)
		.where(eq(tables.userProfile.displayName, 'Teacher Tara'));
	const [evening] = await db
		.update(tables.batch)
		.set({ instructorUserId: tara.userId })
		.where(eq(tables.batch.name, 'Evening'))
		.returning();
	await db
		.insert(tables.memberPrivateNote)
		.values({ memberId: id, note: `Sore knee ${info.project.name}` });
	await db.update(tables.member).set({ address: '12 Hill Road' }).where(eq(tables.member.id, id));
	await db.insert(tables.memberGuardian).values({
		memberId: id,
		name: 'Contact Chetan',
		phone: '9333333333',
		relation: 'brother'
	});
	await db
		.insert(tables.classSession)
		.values({
			batchId: evening.id,
			date: PAST,
			startTime: '17:00',
			endTime: '18:00',
			status: 'closed'
		})
		.onConflictDoNothing();
	const [session] = await db
		.select()
		.from(tables.classSession)
		.where(and(eq(tables.classSession.batchId, evening.id), eq(tables.classSession.date, PAST)));
	await db
		.insert(tables.attendance)
		.values({ memberId: id, date: PAST, sessionId: session.id, status: 'present' });

	// The people of their own batch, looked at but not changed.
	await teacher.goto('/members');
	await teacher.getByRole('searchbox', { name: 'Search by name' }).fill(info.project.name);
	await expect(teacher.getByRole('link', { name: new RegExp(name) })).toBeVisible();
	await expect(teacher.getByRole('link', { name: new RegExp(elsewhere) })).toHaveCount(0);
	await expect(teacher.getByRole('button', { name: 'Filters' })).toHaveCount(0);
	await teacher.getByRole('link', { name: new RegExp(name) }).click();
	await expect(teacher.getByRole('heading', { name, exact: true })).toBeVisible();
	await expect(teacher.getByText('Contact Chetan')).toBeVisible();
	await expect(teacher.getByRole('link', { name: 'Call Contact Chetan' })).toBeVisible();
	await expect(teacher.getByText(`Sore knee ${info.project.name}`)).toBeVisible();
	await expect(teacher.getByText('12 Hill Road')).toHaveCount(0);
	for (const hidden of ['Edit', 'Fees and payments'])
		await expect(teacher.getByRole('link', { name: hidden })).toHaveCount(0);
	await teacher.getByRole('main').getByRole('link', { name: 'Attendance' }).click();
	await expect(teacher.getByText('Attendance calendar')).toBeVisible();
	await expect(teacher.getByText('Tap a day to change it.')).toHaveCount(0);

	for (const path of [`/members/${id}/edit`, `/members/${id}/plan`, '/members/missing']) {
		await teacher.goto(path);
		await expect(teacher.getByText("You don't have permission to do this.")).toBeVisible();
	}
	await teacher.goto(`/members/${otherId}`);
	await expect(teacher.getByRole('heading', { name: elsewhere })).toHaveCount(0);

	// An earlier class: who came, with nothing to tap.
	await teacher.goto(`/attendance?date=${PAST}`);
	await teacher.getByRole('link', { name: /Evening/ }).click();
	await expect(teacher.getByText('Only owners can change an earlier day.')).toBeVisible();
	await expect(teacher.getByRole('listitem').filter({ hasText: name })).toContainText('Came');
	await expect(teacher.getByRole('button', { name: new RegExp(name) })).toHaveCount(0);

	// The owner marks the teacher and records their pay. (The other device's run may have marked them.)
	await db.delete(tables.classTeacher).where(eq(tables.classTeacher.teacherUserId, tara.userId));
	const owner = await (await browser.newContext()).newPage();
	await signIn(owner, 'owner');
	await owner.goto(`/attendance?date=${PAST}`);
	const answers = owner.getByRole('group', { name: 'Evening: Teacher Tara' });
	await answers.getByRole('radio', { name: 'Missed', exact: true }).click();
	const standIn = owner.getByLabel('Who takes this class?');
	await choose(standIn, 'Super Sana');
	await expect(standIn).toBeEnabled();
	await owner.reload();
	await expect(standIn).toHaveText('Super Sana');
	await answers.getByRole('radio', { name: 'Came', exact: true }).click();
	await expect(answers.getByRole('radio', { name: 'Came', exact: true })).toBeChecked();
	await expect(standIn).toHaveCount(0);
	const amount = info.project.name === 'phone' ? '4321' : '4322';
	await owner.goto('/finance/expense');
	await owner.getByRole('radio', { name: 'Other' }).check();
	await choose(owner.getByLabel('Is this a teacher’s pay?'), 'Teacher Tara');
	await owner.getByLabel('Amount (₹)').fill(amount);
	await owner.getByRole('radio', { name: 'Cash' }).check();
	await owner.getByRole('button', { name: 'Save' }).click();
	await expect(owner.getByText('Choose a month.')).toBeVisible();
	await owner.getByLabel('Pay for which month?').click();
	await owner.getByRole('option').nth(1).click();
	await owner.getByRole('button', { name: 'Save' }).click();
	await expect(owner).toHaveURL(/\/finance\?month=/);
	await expect(owner.getByText(/Pay for /).first()).toBeVisible();

	// The teacher sees both.
	await mainNav(teacher).getByRole('link', { name: 'My work' }).click();
	await expect(teacher.getByText(`₹${Number(amount).toLocaleString('en-IN')}`)).toBeVisible();
	await teacher.goto(`/work/${tara.userId}?month=2026-05`);
	await expect(teacher.getByText('Came 1 · Missed 0')).toBeVisible();
	// They look; only owners change a day.
	await expect(teacher.getByText('Tap a day to change it.')).toHaveCount(0);
	await teacher.getByLabel('Mon, 4 May: Came').click();
	await expect(teacher.getByRole('dialog')).toHaveCount(0);
});

test('an owner plans a teacher’s leave for a day to come', async ({ page }) => {
	test.skip(test.info().project.name !== 'phone', 'one shared teacher');
	const { eq } = await import('drizzle-orm');
	const tables = await import('../src/lib/server/db/schema');
	const { db } = await e2eDatabase();
	const [sana] = await db
		.select()
		.from(tables.userProfile)
		.where(eq(tables.userProfile.displayName, 'Super Sana'));
	await db
		.update(tables.batch)
		.set({ instructorUserId: sana.userId })
		.where(eq(tables.batch.name, 'Morning'));
	await signIn(page, 'owner');
	// Next Monday, when there is a class.
	const day = new Date(Date.now() + 86_400_000);
	while (day.getUTCDay() !== 1) day.setUTCDate(day.getUTCDate() + 1);
	const date = day.toISOString().slice(0, 10);
	await page.goto(`/attendance?date=${date}`);
	const row = page.getByRole('group', { name: 'Morning: Super Sana' });
	await expect(row.getByRole('radio', { name: 'Came' })).toHaveCount(0);
	await row.getByRole('radio', { name: 'On leave' }).click();
	await expect(row.getByRole('radio', { name: 'On leave' })).toBeChecked();
	await expect(page.getByLabel('Who takes this class?')).toBeVisible();
	// The teacher's own page shows the leave, in whichever month it falls.
	await page.goto(`/work/${sana.userId}?month=${date.slice(0, 7)}`);
	await expect(page.getByLabel(/On leave/)).toHaveCount(1);
	// And tapping it there takes the leave back.
	const sheet = page.getByRole('dialog');
	await page.getByLabel(/: On leave/).click();
	await sheet.getByRole('radio', { name: 'On leave' }).click();
	await expect(sheet).toHaveCount(0);
	await expect(page.getByLabel(/: On leave/)).toHaveCount(0);

	// A day gone by: missed, with someone else taking the class, then corrected.
	await db.delete(tables.classTeacher).where(eq(tables.classTeacher.date, PAST));
	await page.goto(`/work/${sana.userId}?month=${PAST.slice(0, 7)}`);
	await expect(page.getByText('Came 0 · Missed 0')).toBeVisible();
	await page.getByLabel('Mon, 4 May: Not marked').click();
	await sheet.getByRole('radio', { name: 'Missed' }).click();
	const standIn = sheet.getByLabel('Who takes this class?');
	await choose(standIn, 'Owner One');
	await expect(standIn).toBeEnabled();
	await expect(standIn).toHaveText('Owner One');
	await sheet.getByRole('button', { name: 'Done' }).click();
	await expect(page.getByText('Came 0 · Missed 1')).toBeVisible();
	await page.getByLabel('Mon, 4 May: Missed').click();
	await expect(standIn).toHaveText('Owner One');
	await sheet.getByRole('radio', { name: 'Came' }).click();
	await expect(sheet).toHaveCount(0);
	await expect(page.getByText('Came 1 · Missed 0')).toBeVisible();
	await page.getByLabel('Sun, 3 May: No class').click();
	await expect(sheet.getByText('No class for this teacher on this day.')).toBeVisible();
	await db.delete(tables.classTeacher).where(eq(tables.classTeacher.date, PAST));
	await db.delete(tables.classTeacher).where(eq(tables.classTeacher.date, date));
	await db
		.update(tables.batch)
		.set({ instructorUserId: null })
		.where(eq(tables.batch.name, 'Morning'));
});
