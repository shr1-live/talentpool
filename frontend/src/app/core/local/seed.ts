// Starting data for the local data source. Mirrors database/seed/demo_seed.sql exactly: one small team
// (2 Sales, 1 admin, 5 candidates) and one connected story, from a placement four months ago to interviews
// that happen this week. See docs/DEMO-DATA.md for the walk-through.
import { CatalogSkill } from './engine';
import { SKILL_SEED } from './skills.data';
import { DEMO_RESUMES, ResumeData } from './resumes.data';

export type NotificationType = 'match' | 'note' | 'invite' | 'reschedule' | 'interest' | 'system'
  | 'available' | 'reminder' | 'result' | 'rsvp' | 'nudge' | 'closed' | 'approval';

export interface DbProfile {
  id: string; email: string; fullName: string; role: 'candidate' | 'sales' | 'manager' | 'admin'; title: string | null; yearsExperience: number;
  location: string | null; currentProject: string | null; projectRole: string | null; hoursBooked: number; openToWork: boolean;
  notifyInApp: boolean; notifyEmail: boolean; resumeFileName: string | null; resumeUpdatedAt: string | null;
  avatarHue: string; has: number[]; learning: number[]; createdAt: string; updatedAt: string;
  /** SHA-256 of the password for accounts created with "Create account"; demo accounts have none. */
  passwordHash: string | null;
  /** 'yyyy-mm-dd' */
  projectEndDate: string | null;
  /** When the person last went from fully booked to having free hours; null while fully booked. */
  availableSince: string | null;
  active: boolean;
  lastNudgedAt: string | null;
  /** Who the person reports to, and the project they are on now. */
  managerId?: string | null;
  projectId?: string | null;
  requestedRole?: 'sales' | 'manager' | null;
}
export interface DbClient { id: string; name: string; location: string | null; }
export interface DbRequirement {
  id: string; title: string; shortTitle: string; clientId: string | null; description: string; minExperience: number; hoursNeeded: number;
  startDate: string | null; status: 'open' | 'on_hold' | 'closed'; autoNotify: boolean; learningCredit: boolean;
  must: number[]; nice: number[]; fromJd: number[]; createdBy: string | null; createdAt: string;
  closedReason: 'filled' | 'cancelled' | 'no_candidates' | null; closedAt: string | null;
}
export interface DbParticipant {
  profileId: string; attendance: 'pending' | 'appeared' | 'no_show'; outcome: 'pending' | 'selected' | 'rejected' | 'on_hold' | 'next_round';
  rsvp: 'pending' | 'accepted' | 'declined' | 'reschedule_requested'; rsvpReason: 'on_leave' | 'time_clash' | 'project_deadline' | 'not_interested' | null;
  rsvpAt: string | null; techRating: number | null; commRating: number | null;
  outcomeReason: 'technical' | 'communication' | 'experience' | 'availability' | 'role_closed' | null; feedbackAt: string | null;
}
export type Stage = 'shortlisted' | 'interview' | 'selected' | 'joined' | 'released';
export interface DbShortlist { requirementId: string; profileId: string; addedBy: string | null; createdAt: string; stage: Stage; stageChangedAt: string; }
export interface DbAllocation {
  id: string; profileId: string; requirementId: string | null; project: string; hoursPerWeek: number; startDate: string; endDate: string | null;
  createdBy: string | null; createdAt: string;
}
export interface DbInterview {
  id: string; requirementId: string; mode: 'group' | 'individual'; title: string; startsAt: string; durationMinutes: number;
  status: 'scheduled' | 'rescheduled' | 'cancelled' | 'completed'; previousStartsAt: string | null; meetingUrl: string | null;
  createdBy: string | null; createdAt: string; participants: DbParticipant[];
  round: number; reminded24hAt: string | null; reminded1hAt: string | null; icalSequence: number;
}
export interface DbNotification {
  id: string; profileId: string; type: NotificationType; title: string; body: string; requirementId: string | null;
  interviewId: string | null; senderId: string | null; readAt: string | null; createdAt: string;
}
/** Sales asks a lead "is this person free?" (resource_requests). */
export interface DbApproval {
  id: string; profileId: string; requirementId: string | null; requestedBy: string | null; approverId: string | null; hoursPerWeek: number;
  startDate: string | null; note: string | null; status: 'pending' | 'approved' | 'declined' | 'cancelled'; decisionNote: string | null;
  decidedBy: string | null; decidedVia: 'app' | 'email' | 'teams' | 'mobile' | null; decidedAt: string | null; remindedAt: string | null; createdAt: string;
}
/** One-tap link for one approver (resource_request_links). */
export interface DbApprovalLink { token: string; requestId: string; approverId: string; expiresAt: string; }
/** A real project (projects table). */
export interface DbProject { id: string; name: string; client: string | null; managerId: string | null; status: 'active' | 'closed'; createdAt: string; }
export interface DbResume { profileId: string; requirementId: string | null; data: ResumeData; createdAt: string; updatedAt: string; /** Sales person who last saved it; null when the candidate did. */ updatedBy?: string | null; }
export interface Db {
  version: number;
  skills: CatalogSkill[];
  profiles: DbProfile[];
  clients: DbClient[];
  requirements: DbRequirement[];
  shortlists: DbShortlist[];
  interests: { requirementId: string; profileId: string; createdAt: string }[];
  interviews: DbInterview[];
  notifications: DbNotification[];
  activity: { actorId: string | null; requirementId: string | null; message: string; createdAt: string }[];
  allocations: DbAllocation[];
  availabilityAlerts: { requirementId: string; profileId: string; alertedAt: string }[];
  /** Resume builder: one master resume per person (requirementId null) and one tailored copy per requirement. */
  resumes: DbResume[];
  /** Resource approvals and their one-tap links. */
  approvals: DbApproval[];
  approvalLinks: DbApprovalLink[];
  /** Projects people are on; profiles point at them with projectId. */
  projects: DbProject[];
}

export const DB_VERSION = 8;

/** Brings data saved by an older version up to date, keeping everything people added. */
export function migrateDb(db: Db): Db {
  if (db.version >= DB_VERSION) return db;
  for (const p of db.profiles) {
    p.projectEndDate ??= null;
    p.active ??= true;
    p.lastNudgedAt ??= null;
    if (p.availableSince === undefined) p.availableSince = p.hoursBooked < 40 ? p.updatedAt : null;
  }
  for (const r of db.requirements) { r.closedReason ??= r.status === 'closed' ? 'filled' : null; r.closedAt ??= null; }
  for (const s of db.shortlists) { s.stage ??= 'shortlisted'; s.stageChangedAt ??= s.createdAt; }
  for (const i of db.interviews) {
    i.round ??= 1; i.reminded24hAt ??= null; i.reminded1hAt ??= null; i.icalSequence ??= 0;
    for (const pt of i.participants) {
      pt.rsvp ??= 'pending'; pt.rsvpReason ??= null; pt.rsvpAt ??= null; pt.techRating ??= null; pt.commRating ??= null;
      pt.outcomeReason ??= null; pt.feedbackAt ??= null;
      if (pt.attendance !== 'pending' || pt.outcome !== 'pending') pt.rsvp = 'accepted';
    }
    for (const pt of i.participants) {
      const s = db.shortlists.find(x => x.requirementId === i.requirementId && x.profileId === pt.profileId);
      if (s && s.stage === 'shortlisted') s.stage = 'interview';
    }
  }
  db.allocations ??= [];
  db.availabilityAlerts ??= [];
  db.resumes ??= [];
  db.approvals ??= [];
  db.approvalLinks ??= [];
  db.projects ??= projectsFrom(db.profiles, null);
  db.version = DB_VERSION;
  return db;
}

/** Password for every demo account in local data mode. Listed in README.md and on the sign-in page. */
export const TEST_PASSWORD = 'Test@1234';
/** SHA-256 of `talentpool:${TEST_PASSWORD}`, as produced by hashPassword() in local-api.ts. */
export const TEST_PASSWORD_HASH = 'b9a1d23321e8f9e14e6d8d621d536a4d24a4eb90c593a6383e8498c264170228';

/** Kept for callers: the demo people now sign in with TEST_PASSWORD, so no extra test accounts are added. */
export function ensureTestAccounts(_db: Db): boolean { return false; }

export const newId = () =>
  (globalThis.crypto?.randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  }));

/** Small deterministic PRNG so every fresh browser gets the same history. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Person = [email: string, fullName: string, role: DbProfile['role'], title: string, years: number, location: string,
  project: string | null, projectRole: string | null, booked: number, hue: string, has: string[], learning: string[]];

const PEOPLE: Person[] = [
  ['paul.bennett@demo.55', 'Paul Bennett', 'sales', 'Sales Lead', 9, 'London', null, null, 0, '#FFEDA9', [], []],
  ['emma.clarke@demo.55', 'Emma Clarke', 'sales', 'Account Manager', 6, 'London', null, null, 0, '#E6E9FB', [], []],
  ['maya.fernandes@demo.55', 'Maya Fernandes', 'manager', 'Delivery Manager', 12, 'London', null, null, 0, '#E6E9FB', [], []],
  ['sarah.mitchell@demo.55', 'Sarah Mitchell', 'admin', 'Resource Manager', 11, 'London', null, null, 0, '#F1EBFF', [], []],
  ['john.carter@demo.55', 'John Carter', 'candidate', '.NET Lead', 8, 'London', 'Retail POS modernisation', 'Tech lead, API layer', 20, '#D4DBFF',
    ['angular', 'dotnet-core', 'sql-server', 'azure', 'csharp', 'web-api', 'ef-core'], ['react', 'kubernetes']],
  ['james.wilson@demo.55', 'James Wilson', 'candidate', 'Full-Stack Developer', 4, 'Manchester', 'HR portal revamp', 'Developer', 16, '#E6E9FB',
    ['angular', 'dotnet-core', 'sql-server', 'typescript', 'csharp'], ['azure']],
  ['sophie.taylor@demo.55', 'Sophie Taylor', 'candidate', 'Front-End Engineer', 6, 'Edinburgh', 'Martech dashboard', 'Front-end lead', 10, '#FFEDA9',
    ['react', 'typescript', 'nodejs', 'aws', 'nextjs', 'redux'], ['angular']],
  ['chloe.adams@demo.55', 'Chloe Adams', 'candidate', 'MERN Developer', 3, 'Manchester', null, null, 0, '#D4DBFF',
    ['mongodb', 'express', 'react', 'nodejs', 'javascript'], ['typescript', 'nestjs']],
  // Real data: built from a real resume (D:\resume), not invented. Free since the last project ended in June 2026.
  ['shivanshu@demo.55', 'Shivanshu', 'candidate', 'Full-stack .NET Engineer', 5, 'India', null, null, 0, '#D4DBFF',
    ['dotnet-core', 'csharp', 'aspnet-mvc', 'ef-core', 'web-api', 'react', 'angular', 'typescript', 'html-css', 'sql-server', 'mysql', 'redis', 'power-bi', 'etl', 'java', 'python', 'docker', 'azure-devops', 'jest', 'selenium', 'microservices'], ['llm-agents']],
  ['daniel.harris@demo.55', 'Daniel Harris', 'candidate', 'Data Engineer', 7, 'Leeds', 'Warehouse migration', 'Data engineer', 40, '#E6E9FB',
    ['python', 'spark', 'sql', 'airflow', 'databricks', 'etl'], ['llm-agents']],
];

const CLIENTS: [string, string][] = [
  ['Retail client', 'London, UK'], ['Martech client', 'Stockholm, Sweden'], ['Logistics client', 'Dubai, UAE'], ['Healthtech client', 'Gurugram, India'],
];

export const JD = {
  dotnet: 'We need a senior full-stack engineer to lead a squad of four modernising a retail point-of-sale platform. You will design REST APIs on .NET 8 (C#, Entity Framework Core, SQL Server) and own the Angular back-office used by store managers. Services run on Azure App Service with Azure DevOps pipelines. You will break monolith features into well-tested services, review pull requests, write unit and integration tests with xUnit, and work with the product owner in two-week Agile sprints. Nice to have: Azure Service Bus, Docker and SQL performance tuning.',
  react: 'Build analytics dashboards for a marketing-technology product used by campaign managers. You will write React components in TypeScript, manage state with Redux, and call a Node.js backend-for-frontend over REST and GraphQL. We care about accessibility (WCAG 2.1 AA), responsive layouts, chart performance with large datasets, and unit tests with Jest. Experience with Next.js or Angular is a plus.',
  dataAi: 'Design and run Python and Spark pipelines that feed LLM-based agents for a logistics operator: shipment events, ETAs and exception handling. You will build batch and streaming ETL in Databricks, model data in SQL, orchestrate with Airflow and publish clean feature tables for the AI team. Azure (Data Lake, Event Hubs) preferred. Experience with LangChain, vector databases or prompt evaluation is a bonus.',
  qa: 'Own test automation for a patient-booking platform: Playwright end-to-end suites, API tests for the booking and payments services, and quality gates in Azure DevOps pipelines. You will work with three squads, keep flaky tests under control and report release readiness. Performance testing experience is a plus.',
  spark: 'Build Python and Spark ETL pipelines for shipment and warehouse events, model data in SQL and keep nightly batches reliable with monitoring and data-quality checks.',
  node: 'Build Node.js and Express REST APIs on MongoDB for a clinic-booking product, with authentication, validation, logging and automated tests. 4+ years expected.',
  angular: 'Build Angular screens with RxJS and NgRx for a store-operations tool. Responsive layout, performance and unit tests.',
};

/**
 * The story (days relative to today):
 *  -150  Paul posts "Data Engineer (Spark)"; Daniel interviews at -140, is selected and joins (Warehouse migration, ends in 12 days).
 *   -70  Emma posts "Node.js Developer"; Chloe interviews at -60, not selected (experience). Closed: no candidates.
 *   -40  Paul posts "Angular Front-End Developer"; James is not selected, Chloe misses the interview. Client cancels at -20.
 *   -20  Emma posts "QA Automation Engineer"; the client pauses it (on hold).
 *    -9  Paul posts "Senior Full-Stack Engineer (.NET + Angular)". John and James are notified, John says he's interested and
 *        tailors his resume. Round 1 at -3: John selected (waiting to be allocated), James to round 2 in 2 days (accepted).
 *    -5  Emma posts "React Front-End Developer". Sophie is interested; Emma builds Sophie's tailored resume. Interview tomorrow:
 *        Sophie accepted, Chloe asked for another time.
 *    -1  Paul posts "Data Engineer, agentic AI pipeline". Daniel is notified (free in 12 days) and hasn't answered yet.
 */
export function createSeed(now = new Date()): Db {
  const skills: CatalogSkill[] = SKILL_SEED.map((s, i) => ({ id: i + 1, ...s }));
  const sid = (slug: string) => {
    const s = skills.find(x => x.slug === slug);
    if (!s) throw new Error(`Unknown skill slug in seed: ${slug}`);
    return s.id;
  };
  const at = (days: number, hours = 0) => new Date(now.getTime() + (days * 24 + hours) * 3_600_000).toISOString();
  const dayStart = new Date(now); dayStart.setUTCHours(0, 0, 0, 0);
  /** A clock time on a given day, in UTC hours (5.5 = 11:00 in India, 05:30 in London). */
  const slot = (days: number, utcHours: number) => new Date(dayStart.getTime() + (days * 24 + utcHours) * 3_600_000).toISOString();
  const dateOnly = (days: number) => new Date(dayStart.getTime() + days * 86_400_000).toISOString().slice(0, 10);

  const profiles: DbProfile[] = PEOPLE.map(([email, fullName, role, title, years, location, project, projectRole, booked, hue, has, learning], i) => ({
    id: newId(), email, fullName, role, title, yearsExperience: years, location, currentProject: project, projectRole,
    hoursBooked: booked, openToWork: true, notifyInApp: true, notifyEmail: false, resumeFileName: null, resumeUpdatedAt: null,
    avatarHue: hue, has: has.map(sid), learning: learning.map(sid), createdAt: at(-200 + i), updatedAt: at(-(i % 5) - 1),
    passwordHash: TEST_PASSWORD_HASH, projectEndDate: null, availableSince: null, active: true, lastNudgedAt: null,
  }));
  const who = (email: string) => profiles.find(p => p.email === `${email}@demo.55`)!;
  const [paul, emma, john, james, sophie, chloe, daniel, shivanshu] =
    ['paul.bennett', 'emma.clarke', 'john.carter', 'james.wilson', 'sophie.taylor', 'chloe.adams', 'daniel.harris', 'shivanshu'].map(who);
  john.projectEndDate = dateOnly(21); john.availableSince = at(-30);
  james.availableSince = at(-11);
  sophie.availableSince = at(-6);
  chloe.availableSince = at(-41);
  daniel.projectEndDate = dateOnly(12);

  const clients: DbClient[] = CLIENTS.map(([name, location]) => ({ id: newId(), name, location }));
  const client = (name: string) => clients.find(c => c.name === name)!.id;

  const req = (title: string, shortTitle: string, clientName: string, description: string, minExp: number, hours: number, by: DbProfile,
    createdDaysAgo: number, must: string[], nice: string[], status: DbRequirement['status'] = 'open',
    closed: [DbRequirement['closedReason'], number] | null = null): DbRequirement => ({
    id: newId(), title, shortTitle, clientId: client(clientName), description, minExperience: minExp, hoursNeeded: hours,
    startDate: status === 'closed' ? null : dateOnly(28), status, autoNotify: status === 'open', learningCredit: true,
    must: must.map(sid), nice: nice.map(sid), fromJd: [], createdBy: by.id, createdAt: at(-createdDaysAgo),
    closedReason: closed?.[0] ?? null, closedAt: closed ? at(-closed[1]) : null,
  });
  const spark = req('Data Engineer (Spark)', 'Data engineer, Spark', 'Logistics client', JD.spark, 4, 40, paul, 150, ['python', 'spark'], ['sql'], 'closed', ['filled', 135]);
  const node = req('Node.js Developer', 'Node.js developer', 'Healthtech client', JD.node, 4, 40, emma, 70, ['nodejs', 'mongodb'], ['typescript'], 'closed', ['no_candidates', 55]);
  const angular = req('Angular Front-End Developer', 'Angular front end', 'Retail client', JD.angular, 3, 40, paul, 40, ['angular', 'typescript'], ['rxjs'], 'closed', ['cancelled', 20]);
  const qa = req('QA Automation Engineer', 'QA automation', 'Healthtech client', JD.qa, 4, 40, emma, 20, ['playwright', 'api-testing'], ['azure-devops'], 'on_hold');
  const dotnet = req('Senior Full-Stack Engineer (.NET + Angular)', '.NET + Angular lead', 'Retail client', JD.dotnet, 5, 24, paul, 9, ['angular', 'dotnet-core', 'sql-server'], ['azure']);
  const react = req('React Front-End Developer', 'React front end', 'Martech client', JD.react, 3, 20, emma, 5, ['react', 'typescript'], ['nodejs', 'angular']);
  const dataAi = req('Data Engineer, agentic AI pipeline', 'Data engineer, AI', 'Logistics client', JD.dataAi, 5, 40, paul, 1, ['python', 'spark', 'sql'], ['llm-agents', 'azure']);
  dotnet.startDate = dateOnly(28); react.startDate = dateOnly(35); dataAi.startDate = dateOnly(42); qa.startDate = dateOnly(30);

  const part = (p: DbProfile, x: Partial<DbParticipant> = {}): DbParticipant => ({
    profileId: p.id, attendance: 'pending', outcome: 'pending', rsvp: 'accepted', rsvpReason: null, rsvpAt: null,
    techRating: null, commRating: null, outcomeReason: null, feedbackAt: null, ...x,
  });
  const interview = (r: DbRequirement, mode: DbInterview['mode'], startsAt: string, status: DbInterview['status'], by: DbProfile,
    createdAt: string, participants: DbParticipant[], round = 1): DbInterview => ({
    id: newId(), requirementId: r.id, mode, title: `${r.title}: ${round === 1 ? 'technical round' : `round ${round}`}`, startsAt, durationMinutes: 60,
    status, previousStartsAt: null, meetingUrl: 'https://teams.microsoft.com/l/meetup-join/demo', createdBy: by.id, createdAt, participants,
    round, reminded24hAt: null, reminded1hAt: null, icalSequence: 0,
  });
  const done = (days: number) => ({ rsvpAt: at(days - 2), feedbackAt: at(days, 3) });

  const interviews: DbInterview[] = [
    interview(spark, 'individual', slot(-140, 5), 'completed', paul, at(-144), [
      part(daniel, { attendance: 'appeared', outcome: 'selected', techRating: 5, commRating: 4, ...done(-140) })]),
    interview(node, 'individual', slot(-60, 6), 'completed', emma, at(-63), [
      part(chloe, { attendance: 'appeared', outcome: 'rejected', outcomeReason: 'experience', techRating: 3, commRating: 3, ...done(-60) })]),
    interview(angular, 'group', slot(-30, 5.5), 'completed', paul, at(-33), [
      part(james, { attendance: 'appeared', outcome: 'rejected', outcomeReason: 'technical', techRating: 2, commRating: 4, ...done(-30) }),
      part(chloe, { attendance: 'no_show', outcome: 'rejected', ...done(-30) })]),
    interview(dotnet, 'group', slot(-3, 5.5), 'completed', paul, at(-6), [
      part(john, { attendance: 'appeared', outcome: 'selected', techRating: 5, commRating: 4, ...done(-3) }),
      part(james, { attendance: 'appeared', outcome: 'next_round', techRating: 4, commRating: 3, ...done(-3) })]),
    interview(dotnet, 'individual', slot(2, 6.5), 'scheduled', paul, at(-2), [part(james, { rsvpAt: at(-1) })], 2),
    interview(react, 'group', slot(1, 9.5), 'scheduled', emma, at(-2), [
      part(sophie, { rsvpAt: at(-2, 2) }),
      part(chloe, { rsvp: 'reschedule_requested', rsvpReason: 'time_clash', rsvpAt: at(-1, 4) })]),
  ];
  const [iSpark, , , iDotnet1, iDotnet2, iReact] = interviews;

  const sl = (r: DbRequirement, p: DbProfile, by: DbProfile, daysAgo: number, stage: Stage, changedDaysAgo = daysAgo) =>
    ({ requirementId: r.id, profileId: p.id, addedBy: by.id, createdAt: at(-daysAgo), stage, stageChangedAt: at(-changedDaysAgo) });
  const shortlists: Db['shortlists'] = [
    sl(spark, daniel, paul, 145, 'joined', 125), sl(node, chloe, emma, 64, 'released', 55),
    sl(angular, james, paul, 34, 'released', 20), sl(angular, chloe, paul, 34, 'released', 20),
    sl(dotnet, john, paul, 6, 'selected', 3), sl(dotnet, james, paul, 6, 'interview', 3),
    sl(react, sophie, emma, 3, 'interview', 2), sl(react, chloe, emma, 3, 'interview', 2),
  ];
  const allocations: DbAllocation[] = [{
    id: newId(), profileId: daniel.id, requirementId: spark.id, project: 'Warehouse migration', hoursPerWeek: 40,
    startDate: dateOnly(-125), endDate: dateOnly(12), createdBy: paul.id, createdAt: at(-128),
  }];

  // Notifications: what each person has seen. Older ones are read.
  const notifications: DbNotification[] = [];
  const note = (to: DbProfile, type: NotificationType, title: string, body: string, r: DbRequirement, from: DbProfile | null, created: string,
    read: boolean, interviewId: string | null = null) =>
    notifications.push({ id: newId(), profileId: to.id, type, title, body, requirementId: r.id, interviewId, senderId: from?.id ?? null, readAt: read ? created : null, createdAt: created });
  note(john, 'match', `Good match for you: ${dotnet.title}`, 'Retail client · 24 h/week from next month. Tap "I\'m interested" if it suits you.', dotnet, paul, at(-9), true);
  note(james, 'match', `Good match for you: ${dotnet.title}`, 'Retail client · 24 h/week from next month.', dotnet, paul, at(-9), true);
  note(paul, 'interest', `John Carter is interested in ${dotnet.title}`, 'He has also tailored his resume for the role.', dotnet, john, at(-8), true);
  note(james, 'invite', `Interview: ${dotnet.title}`, 'Technical round, group session. Please accept or suggest another time.', dotnet, paul, at(-6), true, iDotnet1.id);
  note(john, 'invite', `Interview: ${dotnet.title}`, 'Technical round, group session. Please accept or suggest another time.', dotnet, paul, at(-6), true, iDotnet1.id);
  note(john, 'result', `Selected: ${dotnet.title}`, 'Well done. Sales will confirm your start date and hours.', dotnet, paul, at(-3, 3), false, iDotnet1.id);
  note(james, 'result', `Next round: ${dotnet.title}`, 'You are through to round 2. An invite follows.', dotnet, paul, at(-3, 3), true, iDotnet1.id);
  note(james, 'invite', `Round 2: ${dotnet.title}`, 'One-to-one with the client architect.', dotnet, paul, at(-2), false, iDotnet2.id);
  note(paul, 'rsvp', `James Wilson accepted round 2`, dotnet.title, dotnet, james, at(-1), false, iDotnet2.id);
  note(sophie, 'match', `Good match for you: ${react.title}`, 'Martech client · 20 h/week.', react, emma, at(-5), true);
  note(chloe, 'match', `Good match for you: ${react.title}`, 'Martech client · 20 h/week. TypeScript would raise your match.', react, emma, at(-5), true);
  note(emma, 'interest', `Sophie Taylor is interested in ${react.title}`, '', react, sophie, at(-4), true);
  note(sophie, 'system', `Resume prepared for ${react.title}`, 'Emma Clarke prepared a resume for this role from your profile. Open Resume to check it.', react, emma, at(-3), false);
  note(sophie, 'invite', `Interview: ${react.title}`, 'Technical round, group session tomorrow.', react, emma, at(-2), false, iReact.id);
  note(chloe, 'invite', `Interview: ${react.title}`, 'Technical round, group session tomorrow.', react, emma, at(-2), true, iReact.id);
  note(emma, 'rsvp', 'Chloe Adams asked for another time', `${react.title} · time clash`, react, chloe, at(-1, 4), false, iReact.id);
  note(daniel, 'match', `Good match for you: ${dataAi.title}`, 'Logistics client · full time, starts after your current project ends.', dataAi, paul, at(-1), false);
  void iSpark;

  const activity: Db['activity'] = [
    [paul, spark, -150, `Requirement posted: ${spark.title}`], [paul, spark, -128, 'Daniel Harris allocated to Warehouse migration, 40 h/week'],
    [emma, node, -70, `Requirement posted: ${node.title}`], [emma, node, -55, 'Closed: no suitable candidates'],
    [paul, angular, -40, `Requirement posted: ${angular.title}`], [paul, angular, -20, 'Closed: cancelled by the client'],
    [emma, qa, -20, `Requirement posted: ${qa.title}`], [emma, qa, -12, 'Put on hold: client paused hiring'],
    [paul, dotnet, -9, `Requirement posted: ${dotnet.title}`], [paul, dotnet, -9, 'Top 2 profiles auto-notified'],
    [paul, dotnet, -6, 'Group interview sent to John Carter and James Wilson'], [paul, dotnet, -3, 'John Carter selected; James Wilson to round 2'],
    [paul, dotnet, -2, 'Round 2 sent to James Wilson'],
    [emma, react, -5, `Requirement posted: ${react.title}`], [emma, react, -3, 'Tailored resume built for Sophie Taylor'],
    [emma, react, -2, 'Group interview sent to Sophie Taylor and Chloe Adams'],
    [paul, dataAi, -1, `Requirement posted: ${dataAi.title}`], [paul, dataAi, -1, 'Top profile auto-notified'],
  ].map(([by, r, days, message]) => ({ actorId: (by as DbProfile).id, requirementId: (r as DbRequirement).id, message: message as string, createdAt: at(days as number) }));

  const master = (p: DbProfile) => DEMO_RESUMES[p.email];
  const resumes: DbResume[] = [john, james, sophie, chloe, daniel, shivanshu].map((p, i) => ({
    profileId: p.id, requirementId: null, data: structuredClone(master(p)), createdAt: at(-60 + i), updatedAt: at(-20 + i), updatedBy: null,
  }));
  resumes.push({ profileId: john.id, requirementId: dotnet.id, data: structuredClone(master(john)), createdAt: at(-8), updatedAt: at(-7), updatedBy: null });
  resumes.push({ profileId: sophie.id, requirementId: react.id, data: structuredClone(master(sophie)), createdAt: at(-3), updatedAt: at(-3), updatedBy: emma.id });

  // Resource approvals: Paul is waiting on a lead for Shivanshu; Maya approved Sophie from Teams three days ago.
  const maya = who('maya.fernandes');
  const approval = (a: Partial<DbApproval> & Pick<DbApproval, 'profileId' | 'requirementId' | 'requestedBy' | 'createdAt'>): DbApproval => ({
    id: newId(), approverId: null, hoursPerWeek: 40, startDate: dateOnly(28), note: null, status: 'pending', decisionNote: null,
    decidedBy: null, decidedVia: null, decidedAt: null, remindedAt: null, ...a,
  });
  const approvals: DbApproval[] = [
    approval({ profileId: shivanshu.id, requirementId: dotnet.id, requestedBy: paul.id, hoursPerWeek: 24, note: 'Client wants a second .NET profile by Friday.', createdAt: at(0, -5) }),
    approval({ profileId: sophie.id, requirementId: react.id, requestedBy: emma.id, hoursPerWeek: 20, status: 'approved', decisionNote: 'Free from the 1st, go ahead.',
      decidedBy: maya.id, decidedVia: 'teams', decidedAt: at(-3, -2), createdAt: at(-4) }),
  ];

  // Projects and reporting lines: every candidate reports to Maya, who owns their projects.
  for (const p of profiles) if (p.role === 'candidate') p.managerId = maya.id;
  const projects = projectsFrom(profiles, maya.id);
  projects.push({ id: newId(), name: 'Internal tools', client: null, managerId: maya.id, status: 'active', createdAt: at(-30) });

  return {
    projects,
    version: DB_VERSION, skills, profiles, clients,
    requirements: [spark, node, angular, qa, dotnet, react, dataAi], shortlists,
    interests: [{ requirementId: dotnet.id, profileId: john.id, createdAt: at(-8) }, { requirementId: react.id, profileId: sophie.id, createdAt: at(-4) }],
    interviews, notifications, allocations, availabilityAlerts: [], resumes, activity, approvals,
    approvalLinks: [{ token: (newId() + newId()).replace(/-/g, ''), requestId: approvals[0].id, approverId: maya.id, expiresAt: at(14) }],
  };
}

/** Turns the free-text current projects into real projects and links people to them. */
export function projectsFrom(profiles: DbProfile[], managerId: string | null): DbProject[] {
  const out: DbProject[] = [];
  for (const p of profiles) {
    p.managerId ??= null;
    const name = p.currentProject?.trim();
    if (!name) { p.projectId ??= null; continue; }
    let pr = out.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (!pr) out.push(pr = { id: newId(), name, client: null, managerId, status: 'active', createdAt: new Date().toISOString() });
    p.projectId = pr.id;
  }
  return out;
}
