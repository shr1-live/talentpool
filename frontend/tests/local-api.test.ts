// The whole story against the local data API (the same contract as the .NET API).
import './setup';
import '@angular/compiler';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { HttpErrorResponse, HttpHeaders, HttpParams, HttpRequest } from '@angular/common/http';
import { handleLocal, localChangePassword, localRegister, localSignIn, resetLocalData, setScalePeople } from '../src/app/core/local/local-api';
import { TEST_PASSWORD } from '../src/app/core/local/seed';

const SALES = 'paul.bennett@demo.55';
const CANDIDATE = 'john.carter@demo.55';

async function call<T = any>(as: string | null, method: string, path: string, body: unknown = null, params: Record<string, string> = {}): Promise<T> {
  let headers = new HttpHeaders();
  if (as) headers = headers.set('X-Demo-Email', as);
  const req = new HttpRequest(method, path, body, { headers, params: new HttpParams({ fromObject: params }) } as never);
  return (await handleLocal(req as HttpRequest<unknown>, path)).body as T;
}
async function status(p: Promise<unknown>): Promise<number> {
  try { await p; return 200; } catch (e) { assert.ok(e instanceof HttpErrorResponse, String(e)); return e.status; }
}

beforeEach(() => { resetLocalData(); localStorage.clear(); });

test('sign in needs the right password, and the error does not say which part was wrong', async () => {
  await localSignIn(SALES, TEST_PASSWORD);
  await localSignIn(` ${SALES.toUpperCase()} `, TEST_PASSWORD);
  const wrongPw = await localSignIn(SALES, 'nope').catch(e => e.message);
  const noUser = await localSignIn('ghost@demo.55', TEST_PASSWORD).catch(e => e.message);
  assert.equal(wrongPw, 'Wrong email or password.');
  assert.equal(noUser, wrongPw);
});

test('register validates input and blocks duplicates', async () => {
  await assert.rejects(localRegister({ fullName: 'A', email: 'bad', password: 'longenough', role: 'candidate', skills: [] }));
  await assert.rejects(localRegister({ fullName: 'A', email: 'a@b.co', password: 'short', role: 'candidate', skills: [] }));
  await assert.rejects(localRegister({ fullName: ' ', email: 'a@b.co', password: 'longenough', role: 'candidate', skills: [] }));
  await assert.rejects(localRegister({ fullName: 'Asha Rao', email: 'asha@b.co', password: 'password1', role: 'candidate', skills: [] }), /common/);
  await assert.rejects(localRegister({ fullName: 'Asha Rao', email: 'asha@b.co', password: 'asharao2026', role: 'candidate', skills: [] }), /name or email/);
  await localRegister({ fullName: 'Asha Rao', email: 'Asha@B.co', password: 'river7stone', role: 'candidate', skills: ['Angular'] });
  await assert.rejects(localRegister({ fullName: 'Asha', email: 'asha@b.co', password: 'river7stone', role: 'candidate', skills: [] }));
  await localSignIn('asha@b.co', 'river7stone');
});

test('password change checks the current password', async () => {
  await assert.rejects(localChangePassword(CANDIDATE, 'wrong', 'Harbour7view'));
  await assert.rejects(localChangePassword(CANDIDATE, TEST_PASSWORD, 'short'));
  await localChangePassword(CANDIDATE, TEST_PASSWORD, 'Harbour7view');
  await localSignIn(CANDIDATE, 'Harbour7view');
  await assert.rejects(localSignIn(CANDIDATE, TEST_PASSWORD));
});

test('no identity means 401; candidates cannot reach sales or admin routes', async () => {
  assert.equal(await status(call(null, 'GET', '/api/me')), 401);
  assert.equal(await status(call('ghost@x.y', 'GET', '/api/me')), 401);
  for (const [m, p] of [['GET', '/api/requirements'], ['GET', '/api/profiles'], ['GET', '/api/dashboard'], ['GET', '/api/exports/pool.csv'], ['POST', '/api/requirements']] as const)
    assert.equal(await status(call(CANDIDATE, m, p, {})), 403, `${m} ${p}`);
  assert.equal(await status(call(SALES, 'GET', '/api/admin/users')), 403);
});

test('requirement validation rejects bad input', async () => {
  const base = { title: 'Dev', mustSkills: ['Angular'], hoursNeeded: 20 };
  assert.equal(await status(call(SALES, 'POST', '/api/requirements', { ...base, title: '  ' })), 400);
  assert.equal(await status(call(SALES, 'POST', '/api/requirements', { ...base, mustSkills: [] })), 400);
  assert.equal(await status(call(SALES, 'POST', '/api/requirements', { ...base, hoursNeeded: 0 })), 400);
  assert.equal(await status(call(SALES, 'POST', '/api/requirements', { ...base, hoursNeeded: 41 })), 400);
  assert.equal(await status(call(SALES, 'POST', '/api/requirements', { ...base, title: 'x'.repeat(201) })), 400);
  assert.equal(await status(call(SALES, 'POST', '/api/requirements', { ...base, description: 'x'.repeat(20_001) })), 400);
  assert.equal(await status(call(SALES, 'POST', '/api/requirements', { ...base, mustSkills: Array.from({ length: 31 }, (_, i) => `s${i}`) })), 400);
  assert.equal(await status(call(SALES, 'POST', '/api/requirements', { ...base, minExperience: -1 })), 400);
  assert.equal(await status(call(SALES, 'PUT', '/api/me/profile', { hoursBooked: 99 })), 400);
  assert.equal(await status(call(CANDIDATE, 'PUT', '/api/me/profile', { hoursBooked: -1 })), 400);
  assert.equal(await status(call(CANDIDATE, 'PUT', '/api/me/profile', { fullName: 'x'.repeat(101) })), 400);
  assert.equal(await status(call(CANDIDATE, 'PUT', '/api/me/profile', { yearsExperience: 51 })), 400);
  assert.equal(await status(call(CANDIDATE, 'PUT', '/api/me/profile', { projectEndDate: '31/12/2026' })), 400);
  // Text is stored as text: markup comes back unchanged and is never interpreted by the API.
  const me = await call(CANDIDATE, 'PUT', '/api/me/profile', { title: '<img src=x onerror=alert(1)>' });
  assert.equal(me.title, '<img src=x onerror=alert(1)>');
});

test('full story: post -> top 3 notified -> interest -> shortlist -> interview -> answer', async () => {
  const posted = await call(SALES, 'POST', '/api/requirements', {
    title: 'Angular + .NET engineer', clientName: 'Test client', mustSkills: ['Angular', '.NET Core'], niceSkills: ['Azure'],
    minExperience: 3, hoursNeeded: 20, description: 'Needs 4+ years.', autoNotify: true,
  });
  const rid = posted.requirement.id as string;
  assert.ok(posted.notified >= 1 && posted.notified <= 3, `notified ${posted.notified}`);

  const matches = await call<any[]>(SALES, 'GET', `/api/requirements/${rid}/matches`);
  assert.ok(matches.length > 0);
  for (let i = 1; i < matches.length; i++) assert.ok(matches[i - 1].total >= matches[i].total, 'ranked best first');

  const opps = await call<any>(CANDIDATE, 'GET', '/api/me/opportunities');
  assert.ok(JSON.stringify(opps).includes(rid), 'John sees the new role');
  await call(CANDIDATE, 'POST', `/api/me/opportunities/${rid}/interest`, {});

  const me = await call(CANDIDATE, 'GET', '/api/me');
  await call(SALES, 'PUT', `/api/requirements/${rid}/shortlist/${me.id}`);
  await call(SALES, 'PUT', `/api/requirements/${rid}/shortlist/${me.id}`); // twice is harmless
  const list = await call<any[]>(SALES, 'GET', `/api/requirements/${rid}/shortlist`);
  assert.equal(list.filter(x => (x.profileId ?? x.profile?.id) === me.id).length, 1);

  assert.equal(await status(call(SALES, 'POST', `/api/requirements/${rid}/interviews`, { mode: 'group', startsAt: new Date(Date.now() - 86_400_000).toISOString() })), 400, 'no interviews in the past');
  const at = new Date(Date.now() + 3 * 86_400_000); at.setUTCHours(10, 0, 0, 0);
  for (const meetingUrl of ['javascript:alert(1)', 'http://teams.example.com/x', 'teams link', 'data:text/html,hi'])
    assert.equal(await status(call(SALES, 'POST', `/api/requirements/${rid}/interviews`, { mode: 'group', startsAt: at.toISOString(), meetingUrl })), 400, meetingUrl);
  assert.equal(await status(call(SALES, 'POST', `/api/requirements/${rid}/interviews`, { mode: 'group', startsAt: new Date(Date.now() + 400 * 86_400_000).toISOString() })), 400, 'not years ahead');
  const iv = await call(SALES, 'POST', `/api/requirements/${rid}/interviews`, { mode: 'group', startsAt: at.toISOString(), durationMinutes: 45 });
  const ivId = (Array.isArray(iv) ? iv[0] : iv).id as string;
  assert.ok(ivId);

  const mine = await call<any[]>(CANDIDATE, 'GET', '/api/me/interviews');
  assert.ok(mine.some(x => x.id === ivId || x.interviewId === ivId));
  assert.equal(await status(call(CANDIDATE, 'PUT', `/api/me/interviews/${ivId}/response`, { response: 'declined' })), 400, 'a decline needs a reason');
  await call(CANDIDATE, 'PUT', `/api/me/interviews/${ivId}/response`, { response: 'accepted' });

  // Someone not invited cannot answer it.
  assert.equal(await status(call('sophie.taylor@demo.55', 'PUT', `/api/me/interviews/${ivId}/response`, { response: 'accepted' })), 404);

  const bell = await call<any>(CANDIDATE, 'GET', '/api/me/notifications');
  assert.ok(JSON.stringify(bell).length > 2);
});

test('only candidates can be shortlisted', async () => {
  const reqs = await call<any[]>(SALES, 'GET', '/api/requirements');
  const open = reqs.find(r => r.status === 'open');
  const emma = (await call<any[]>(SALES, 'GET', '/api/profiles', null, { q: 'Emma' })).find?.((p: any) => p.email === 'emma.clarke@demo.55');
  const salesMe = await call(SALES, 'GET', '/api/me');
  assert.equal(await status(call(SALES, 'PUT', `/api/requirements/${open.id}/shortlist/${emma?.id ?? salesMe.id}`)), 400);
});

test('300 load-test people: pool and ranking stay correct', async () => {
  const n = setScalePeople(true);
  assert.ok(n >= 300);
  const reqs = await call<any[]>(SALES, 'GET', '/api/requirements');
  const t0 = performance.now();
  const m = await call<any[]>(SALES, 'GET', `/api/requirements/${reqs.find(r => r.status === 'open').id}/matches`);
  assert.ok(performance.now() - t0 < 2000, 'ranking 300 people takes under 2 s');
  assert.ok(m.length > 100);
  assert.equal(setScalePeople(false), 0);
});

test('the Atlas assistant is reported off in local data mode, for every role', async () => {
  for (const who of [SALES, CANDIDATE]) {
    const t = await call(who, 'GET', '/api/assist/token');
    assert.deepEqual(t, { enabled: false, token: null, expiresAt: null, apiUrl: null });
  }
});

test('every dashboard card equals its chart and its list, for every period', async () => {
  for (const period of ['30d', '90d', '12m']) {
    const d = await call(SALES, 'GET', '/api/dashboard', null, { period });
    const sum = (k: string) => d.trend.reduce((n: number, t: any) => n + t[k], 0);
    const total = async (metric: string) => (await call(SALES, 'GET', '/api/dashboard/details', null, { period, metric })).total;
    assert.equal(d.kpis.interviewsScheduled, sum('scheduled'), `${period} chart adds up`);
    assert.equal(d.kpis.interviewsScheduled, d.kpis.interviewsAppeared + d.kpis.noShows + d.kpis.awaitingResult);
    for (const t of d.trend) assert.equal(t.scheduled, t.appeared + t.noShow + t.waiting);
    assert.equal(await total('interviews'), d.kpis.interviewsScheduled);
    assert.equal(await total('attended'), d.kpis.interviewsAppeared);
    assert.equal(await total('hired'), d.kpis.selected);
    assert.equal(await total('upcoming'), d.kpis.upcomingInterviews);
    assert.equal(await total('open'), d.kpis.openRequirements);
    assert.equal(await total('available'), d.kpis.availableProfiles);
  }
  assert.equal(await status(call(SALES, 'GET', '/api/dashboard/details', null, { metric: 'salaries' })), 400);
  assert.equal(await status(call(CANDIDATE, 'GET', '/api/dashboard/details', null, { metric: 'hired' })), 403);
});

test('signing up as staff asks for access; an admin grants it', async () => {
  const ADMIN = 'sarah.mitchell@demo.55';
  await localRegister({ fullName: 'Ravi Menon', email: 'ravi@b.co', password: 'river7stone', role: 'manager', skills: [] });
  const me = await call('ravi@b.co', 'GET', '/api/me');
  assert.equal(me.role, 'candidate');
  assert.equal(me.requestedRole, 'manager');
  assert.equal(await status(call('ravi@b.co', 'GET', '/api/profiles')), 403);
  const users = await call(ADMIN, 'GET', '/api/admin/users');
  assert.equal(users[0].email, 'ravi@b.co', 'waiting requests come first');
  await call(ADMIN, 'PUT', `/api/admin/users/${me.id}`, { role: 'manager' });
  const after = await call('ravi@b.co', 'GET', '/api/me');
  assert.equal(after.role, 'manager');
  assert.equal(after.requestedRole, null);
  assert.equal(await status(call('ravi@b.co', 'GET', '/api/profiles')), 200);
});

test('an interview cannot be moved into the past', async () => {
  const [r] = (await call(SALES, 'GET', '/api/requirements')).filter((x: any) => x.shortlistCount > 0);
  const [iv] = (await call(SALES, 'GET', `/api/requirements/${r.id}/interviews`)).filter((x: any) => new Date(x.startsAt) > new Date());
  assert.ok(iv, 'the story has an upcoming interview');
  assert.equal(await status(call(SALES, 'PUT', `/api/interviews/${iv.id}/reschedule`, { startsAt: new Date(Date.now() - 86_400_000).toISOString() })), 400);
});

test('a candidate can list managers and projects to choose their own', async () => {
  const managers = await call(CANDIDATE, 'GET', '/api/directory/managers');
  assert.ok(managers.some((m: any) => m.fullName === 'Maya Fernandes'));
  assert.ok((await call(CANDIDATE, 'GET', '/api/directory/projects')).length > 0);
  assert.equal(await status(call(CANDIDATE, 'GET', '/api/team/projects')), 403);
});
