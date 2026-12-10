// Starting data for the local data source. Mirrors database/seed/demo_seed.sql: same people, clients,
// open requirements and pipeline, plus 12 months of closed requirements and interviews for the dashboard.
import { CatalogSkill } from './engine';
import { SKILL_SEED } from './skills.data';
import { DEMO_RESUMES, ResumeData } from './resumes.data';

export type NotificationType = 'match' | 'note' | 'invite' | 'reschedule' | 'interest' | 'system'
  | 'available' | 'reminder' | 'result' | 'rsvp' | 'nudge' | 'closed';

export interface DbProfile {
  id: string; email: string; fullName: string; role: 'candidate' | 'sales' | 'admin'; title: string | null; yearsExperience: number;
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
}

export const DB_VERSION = 3;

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
  db.version = DB_VERSION;
  return db;
}

/**
 * Sign-in test accounts for local data mode (email + password). They are added to every browser's data,
 * including data saved before they existed. Listed in README.md.
 */
export const TEST_PASSWORD = 'Test@1234';
/** SHA-256 of `talentpool:${TEST_PASSWORD}`, as produced by hashPassword() in local-api.ts. */
const TEST_PASSWORD_HASH = 'b9a1d23321e8f9e14e6d8d621d536a4d24a4eb90c593a6383e8498c264170228';

export function ensureTestAccounts(db: Db): boolean {
  const accounts: [string, string, DbProfile['role'], string, number, number, string[]][] = [
    ['test.candidate@talentpool.local', 'Test Candidate', 'candidate', 'Full-Stack Developer', 5, 10, ['angular', 'dotnet-core', 'sql-server', 'azure']],
    ['test.sales@talentpool.local', 'Test Sales', 'sales', 'Sales Manager', 6, 0, []],
    ['test.admin@talentpool.local', 'Test Admin', 'admin', 'Resource Manager', 8, 0, []],
  ];
  let added = false;
  for (const [email, fullName, role, title, years, booked, skills] of accounts) {
    if (db.profiles.some(p => p.email === email)) continue;
    const at = new Date().toISOString();
    db.profiles.push({
      id: newId(), email, fullName, role, title, yearsExperience: years, location: 'London', currentProject: null, projectRole: null,
      hoursBooked: booked, openToWork: true, notifyInApp: true, notifyEmail: false, resumeFileName: null, resumeUpdatedAt: null,
      avatarHue: role === 'sales' ? '#FFEDA9' : '#D4DBFF',
      has: skills.map(slug => db.skills.find(s => s.slug === slug)?.id).filter((id): id is number => id !== undefined),
      learning: [], createdAt: at, updatedAt: at, passwordHash: TEST_PASSWORD_HASH,
      projectEndDate: null, availableSince: role === 'candidate' ? at : null, active: true, lastNudgedAt: null,
    });
    added = true;
  }
  return added;
}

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

const PEOPLE: [string, string, DbProfile['role'], string, number, string, string | null, string | null, number, string, string[], string[]][] = [
  ['paul.bennett@demo.55', 'Paul Bennett', 'sales', 'Sales Lead', 9, 'London', null, null, 0, '#FFEDA9', [], []],
  ['emma.clarke@demo.55', 'Emma Clarke', 'sales', 'Account Manager', 6, 'Stockholm', null, null, 0, '#E3FFF0', [], []],
  ['sarah.mitchell@demo.55', 'Sarah Mitchell', 'admin', 'Resource Manager', 11, 'London', null, null, 0, '#F1EBFF', [], []],
  ['john.carter@demo.55', 'John Carter', 'candidate', '.NET Lead', 8, 'London', 'Retail POS modernisation', 'Tech lead, API layer', 20, '#D4DBFF',
    ['angular', 'dotnet-core', 'sql-server', 'azure', 'csharp', 'web-api', 'ef-core'], ['react', 'kubernetes']],
  ['james.wilson@demo.55', 'James Wilson', 'candidate', 'Full-Stack Developer', 4, 'Manchester', 'HR portal revamp', 'Developer', 16, '#E3FFF0',
    ['angular', 'dotnet-core', 'sql-server', 'typescript'], ['azure']],
  ['olivia.brown@demo.55', 'Olivia Brown', 'candidate', 'Angular Developer', 5, 'Bristol', null, null, 0, '#FFEDA9',
    ['angular', 'typescript', 'rxjs', 'ngrx', 'sql-server', 'html-css'], ['dotnet-core']],
  ['michael.turner@demo.55', 'Michael Turner', 'candidate', 'Senior .NET Engineer', 10, 'London', 'Fintech API platform', 'Senior engineer', 32, '#D4DBFF',
    ['dotnet-core', 'csharp', 'sql-server', 'azure', 'azure-devops', 'microservices'], ['angular']],
  ['sophie.taylor@demo.55', 'Sophie Taylor', 'candidate', 'Front-End Engineer', 6, 'Edinburgh', 'Martech dashboard', 'Front-end lead', 10, '#E3FFF0',
    ['react', 'typescript', 'nodejs', 'aws', 'nextjs', 'redux'], ['angular']],
  ['daniel.harris@demo.55', 'Daniel Harris', 'candidate', 'Data Engineer', 7, 'Leeds', 'Warehouse migration', 'Data engineer', 20, '#FFEDA9',
    ['python', 'spark', 'sql', 'airflow', 'databricks', 'etl'], ['llm-agents']],
  ['laura.evans@demo.55', 'Laura Evans', 'candidate', 'Backend Engineer (Java)', 9, 'Birmingham', 'Payments core', 'Backend engineer', 36, '#D4DBFF',
    ['java', 'spring-boot', 'kafka', 'sql', 'microservices', 'postgresql'], ['go']],
  ['thomas.wright@demo.55', 'Thomas Wright', 'candidate', 'Cloud & DevOps Engineer', 6, 'London', 'Infra uplift', 'DevOps engineer', 24, '#E3FFF0',
    ['azure', 'kubernetes', 'terraform', 'docker', 'dotnet-core', 'github-actions'], ['python']],
  ['chloe.adams@demo.55', 'Chloe Adams', 'candidate', 'MERN Developer', 3, 'Manchester', null, null, 0, '#FFEDA9',
    ['mongodb', 'express', 'react', 'nodejs', 'javascript'], ['typescript', 'nestjs']],
  ['ryan.cooper@demo.55', 'Ryan Cooper', 'candidate', 'ML Engineer', 5, 'Cambridge', 'Claims triage model', 'ML engineer', 30, '#D4DBFF',
    ['python', 'machine-learning', 'deep-learning', 'llm', 'fastapi'], ['llm-agents', 'databricks']],
  ['grace.hughes@demo.55', 'Grace Hughes', 'candidate', 'QA Automation Lead', 8, 'Glasgow', 'Retail POS modernisation', 'QA lead', 20, '#E3FFF0',
    ['playwright', 'selenium', 'api-testing', 'xunit', 'azure-devops'], ['performance-testing']],
  ['oliver.scott@demo.55', 'Oliver Scott', 'candidate', 'Java Full-Stack', 5, 'Leeds', null, null, 8, '#FFEDA9',
    ['java', 'spring-boot', 'hibernate', 'angular', 'mysql'], ['kubernetes']],
  ['hannah.lewis@demo.55', 'Hannah Lewis', 'candidate', 'Data Analyst', 4, 'Dubai', 'Ops reporting', 'Analyst', 24, '#D4DBFF',
    ['sql', 'power-bi', 'python', 'snowflake'], ['dbt']],
  ['ethan.morris@demo.55', 'Ethan Morris', 'candidate', 'Mobile Developer', 6, 'Bristol', 'Field app', 'Flutter lead', 12, '#E3FFF0',
    ['flutter', 'android', 'react-native', 'nodejs'], ['ios']],
];

const CLIENTS: [string, string][] = [
  ['Retail client', 'London, UK'], ['Fintech client', 'London, UK'], ['Martech client', 'Stockholm, Sweden'],
  ['Logistics client', 'Dubai, UAE'], ['Insurance client', 'Stockholm, Sweden'], ['Healthtech client', 'Gurugram, India'],
];

/** Past roles: must-have skills, title and job description. Same list as demo_seed.sql. */
export const HISTORIC_ROLES: [string, string, string, string][] = [
  ['angular', 'dotnet-core', 'Full-Stack .NET Developer', 'Build features end to end on ASP.NET Core Web API and Angular for a line-of-business platform. SQL Server, REST APIs, unit tests and code review in an Agile team.'],
  ['react', 'typescript', 'React Developer', 'Develop React and TypeScript screens for a customer-facing web app. Component libraries, REST integration, accessibility and Jest tests.'],
  ['python', 'spark', 'Data Engineer (Spark)', 'Build Python and Spark ETL pipelines, model data in SQL and keep nightly batches reliable with monitoring and data-quality checks.'],
  ['java', 'spring-boot', 'Java Backend Developer', 'Design Spring Boot microservices and REST APIs, with Kafka events, PostgreSQL and CI/CD pipelines.'],
  ['azure', 'kubernetes', 'Azure DevOps Engineer', 'Run AKS clusters on Azure with Terraform, Helm and GitHub Actions. Monitoring, cost control and on-call support.'],
  ['dotnet-core', 'azure', 'Senior .NET Developer (Azure)', 'Build .NET services on Azure Functions and App Service, with Service Bus messaging, Cosmos DB and Azure DevOps pipelines.'],
  ['angular', 'typescript', 'Angular Front-End Developer', 'Build Angular screens with RxJS and NgRx for a data-heavy internal tool. Responsive layout, performance and unit tests.'],
  ['nodejs', 'mongodb', 'Node.js Developer', 'Build Node.js and Express REST APIs on MongoDB, with authentication, validation, logging and automated tests.'],
];

export function createSeed(now = new Date()): Db {
  const skills: CatalogSkill[] = SKILL_SEED.map((s, i) => ({ id: i + 1, ...s }));
  const sid = (slug: string) => {
    const s = skills.find(x => x.slug === slug);
    if (!s) throw new Error(`Unknown skill slug in seed: ${slug}`);
    return s.id;
  };
  const at = (days: number, hours = 0, minutes = 0) => new Date(now.getTime() + ((days * 24 + hours) * 60 + minutes) * 60_000).toISOString();
  const dayStart = new Date(now); dayStart.setUTCHours(0, 0, 0, 0);
  const dateOnly = (days: number) => new Date(dayStart.getTime() + days * 86_400_000).toISOString().slice(0, 10);

  const profiles: DbProfile[] = PEOPLE.map(([email, fullName, role, title, years, location, project, projectRole, booked, hue, has, learning], i) => ({
    id: newId(), email, fullName, role, title, yearsExperience: years, location, currentProject: project, projectRole,
    hoursBooked: booked, openToWork: true, notifyInApp: true, notifyEmail: false, resumeFileName: null, resumeUpdatedAt: null,
    avatarHue: hue, has: has.map(sid), learning: learning.map(sid), createdAt: at(-120 + i), updatedAt: at(-(i % 9) - 1, -i), passwordHash: null,
    projectEndDate: null, availableSince: role === 'candidate' && booked < 40 ? at(-10) : null, active: true, lastNudgedAt: null,
  }));
  const byEmail = (email: string) => profiles.find(p => p.email === email)!;
  const paul = byEmail('paul.bennett@demo.55');
  const emma = byEmail('emma.clarke@demo.55');

  const clients: DbClient[] = CLIENTS.map(([name, location]) => ({ id: newId(), name, location }));
  const client = (name: string) => clients.find(c => c.name === name)!.id;

  const open = (title: string, shortTitle: string, clientName: string, description: string, minExp: number, hours: number, startIn: number,
    by: DbProfile, createdHoursAgo: number, must: string[], nice: string[]): DbRequirement => ({
    id: newId(), title, shortTitle, clientId: client(clientName), description, minExperience: minExp, hoursNeeded: hours,
    startDate: dateOnly(startIn), status: 'open', autoNotify: true, learningCredit: true,
    must: must.map(sid), nice: nice.map(sid), fromJd: [], createdBy: by.id, createdAt: at(0, -createdHoursAgo),
    closedReason: null, closedAt: null,
  });
  const dotnetLead = open('Senior Full-Stack Engineer (.NET + Angular)', '.NET + Angular lead', 'Retail client',
    'We need a senior full-stack engineer to lead a squad of four modernising a retail point-of-sale platform. You will design REST APIs on .NET 8 (C#, Entity Framework Core, SQL Server) and own the Angular back-office used by store managers. Services run on Azure App Service with Azure DevOps pipelines. You will break monolith features into well-tested services, review pull requests, write unit and integration tests with xUnit, and work with the product owner in two-week Agile sprints. Nice to have: Azure Service Bus, Docker and SQL performance tuning.', 5, 24, 28, paul, 2,
    ['angular', 'dotnet-core', 'sql-server'], ['azure']);
  const reactFe = open('React Front-End Developer', 'React front end', 'Martech client',
    'Build analytics dashboards for a marketing-technology product used by campaign managers. You will write React components in TypeScript, manage state with Redux, and call a Node.js backend-for-frontend over REST and GraphQL. We care about accessibility (WCAG 2.1 AA), responsive layouts, chart performance with large datasets, and unit tests with Jest. Experience with Next.js or Angular is a plus.', 3, 20, 35, emma, 144, ['react', 'typescript'], ['nodejs', 'angular']);
  const dataAi = open('Data Engineer, agentic AI pipeline', 'Data engineer, AI', 'Logistics client',
    'Design and run Python and Spark pipelines that feed LLM-based agents for a logistics operator: shipment events, ETAs and exception handling. You will build batch and streaming ETL in Databricks, model data in SQL, orchestrate with Airflow and publish clean feature tables for the AI team. Azure (Data Lake, Event Hubs) preferred. Experience with LangChain, vector databases or prompt evaluation is a bonus.', 5, 40, 42, paul, 120, ['python', 'spark', 'sql'], ['llm-agents', 'azure']);

  const requirements: DbRequirement[] = [dotnetLead, reactFe, dataAi];
  const interviews: DbInterview[] = [];
  const shortlists: Db['shortlists'] = [];
  const allocations: DbAllocation[] = [];
  const candidates = profiles.filter(p => p.role === 'candidate').sort((a, b) => a.email.localeCompare(b.email));

  // 12 months of closed requirements, each with one completed interview round.
  const rnd = mulberry32(55);
  for (let m = 0; m <= 11; m++) {
    const perMonth = 2 + Math.floor(rnd() * 3);
    for (let k = 0; k < perMonth; k++) {
      const [s1, s2, roleTitle, roleJd] = HISTORIC_ROLES[Math.floor(rnd() * HISTORIC_ROLES.length)];
      const stack = [s1, s2];
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - m, 1));
      const when = new Date(monthStart.getTime() + (Math.floor(rnd() * 26) * 24 + 9 + Math.floor(rnd() * 8)) * 3_600_000);
      if (when > now) continue;
      const req: DbRequirement = {
        id: newId(), title: roleTitle, shortTitle: roleTitle, clientId: clients[Math.floor(rnd() * clients.length)].id,
        description: roleJd, minExperience: 3 + Math.floor(rnd() * 4), hoursNeeded: 40, startDate: null,
        status: 'closed', autoNotify: false, learningCredit: true, must: [...new Set(stack.map(sid))], nice: [], fromJd: [],
        createdBy: (rnd() < 0.6 ? paul : emma).id, createdAt: new Date(when.getTime() - 10 * 86_400_000).toISOString(),
        closedReason: null, closedAt: new Date(when.getTime() + 5 * 86_400_000).toISOString(),
      };
      requirements.push(req);
      const participants: DbParticipant[] = [];
      const n = 2 + Math.floor(rnd() * 3);
      for (let j = 0; j < n; j++) {
        const p = candidates[Math.floor(rnd() * candidates.length)];
        const r = rnd();
        if (participants.some(x => x.profileId === p.id)) continue;
        // 30% selected (ratings 4-5), 50% not selected with a reason (ratings 2-3), 20% no-show
        const selected = r < 0.3, rejected = r >= 0.3 && r < 0.8;
        participants.push({
          profileId: p.id,
          attendance: r < 0.8 ? 'appeared' : 'no_show',
          outcome: selected ? 'selected' : 'rejected',
          rsvp: 'accepted', rsvpReason: null, rsvpAt: new Date(when.getTime() - 2 * 86_400_000).toISOString(),
          techRating: selected ? 4 + Math.floor(rnd() * 2) : rejected ? 2 + Math.floor(rnd() * 2) : null,
          commRating: selected ? 4 + Math.floor(rnd() * 2) : rejected ? 2 + Math.floor(rnd() * 3) : null,
          outcomeReason: rejected ? (['technical', 'technical', 'communication', 'experience', 'availability'] as const)[Math.floor(rnd() * 5)] : null,
          feedbackAt: new Date(when.getTime() + 86_400_000).toISOString(),
        });
        shortlists.push({
          requirementId: req.id, profileId: p.id, addedBy: req.createdBy, createdAt: new Date(when.getTime() - 7 * 86_400_000).toISOString(),
          stage: selected ? 'joined' : 'released', stageChangedAt: new Date(when.getTime() + 3 * 86_400_000).toISOString(),
        });
        if (selected) {
          const start = new Date(when.getTime() + 14 * 86_400_000);
          allocations.push({
            id: newId(), profileId: p.id, requirementId: req.id, project: req.title, hoursPerWeek: 40,
            startDate: start.toISOString().slice(0, 10), endDate: new Date(start.getTime() + 182 * 86_400_000).toISOString().slice(0, 10),
            createdBy: req.createdBy, createdAt: start.toISOString(),
          });
        }
      }
      req.closedReason = participants.some(x => x.outcome === 'selected') ? 'filled' : rnd() < 0.5 ? 'no_candidates' : 'cancelled';
      interviews.push({
        id: newId(), requirementId: req.id, mode: rnd() < 0.6 ? 'group' : 'individual', title: 'Technical round',
        startsAt: when.toISOString(), durationMinutes: 60, status: 'completed', previousStartsAt: null, meetingUrl: null,
        createdBy: req.createdBy, createdAt: req.createdAt, participants, round: 1, reminded24hAt: null, reminded1hAt: null, icalSequence: 0,
      });
    }
  }

  // Current pipeline on the .NET + Angular requirement: shortlist and an upcoming group interview.
  const john = byEmail('john.carter@demo.55');
  const james = byEmail('james.wilson@demo.55');
  const upcoming = new Date(dayStart.getTime() + (3 * 24 + 5.5) * 3_600_000).toISOString();
  const fresh = (profileId: string, rsvp: DbParticipant['rsvp'], rsvpAt: string | null): DbParticipant => ({
    profileId, attendance: 'pending', outcome: 'pending', rsvp, rsvpReason: null, rsvpAt, techRating: null, commRating: null, outcomeReason: null, feedbackAt: null,
  });
  [john, james].forEach((p, i) => shortlists.push({ requirementId: dotnetLead.id, profileId: p.id, addedBy: paul.id, createdAt: at(0, -1, i), stage: 'interview', stageChangedAt: at(0, -1) }));
  interviews.push({
    id: newId(), requirementId: dotnetLead.id, mode: 'group', title: `${dotnetLead.title}: technical round`, startsAt: upcoming,
    durationMinutes: 60, status: 'scheduled', previousStartsAt: null, meetingUrl: null, createdBy: paul.id, createdAt: at(0, -1),
    participants: [fresh(john.id, 'accepted', at(0, 0, -40)), fresh(james.id, 'pending', null)],
    round: 1, reminded24hAt: null, reminded1hAt: null, icalSequence: 0,
  });

  // React role: a round held 2 days ago that still needs feedback.
  const sophie = byEmail('sophie.taylor@demo.55');
  const chloe = byEmail('chloe.adams@demo.55');
  [sophie, chloe].forEach(p => shortlists.push({ requirementId: reactFe.id, profileId: p.id, addedBy: emma.id, createdAt: at(-4), stage: 'interview', stageChangedAt: at(-3) }));
  interviews.push({
    id: newId(), requirementId: reactFe.id, mode: 'group', title: `${reactFe.title}: technical round`,
    startsAt: new Date(dayStart.getTime() - 2 * 86_400_000 + 5 * 3_600_000).toISOString(), durationMinutes: 60, status: 'scheduled',
    previousStartsAt: null, meetingUrl: null, createdBy: emma.id, createdAt: at(-3),
    participants: [fresh(sophie.id, 'accepted', at(-3)), fresh(chloe.id, 'accepted', at(-3))],
    round: 1, reminded24hAt: at(-3), reminded1hAt: at(-2, -1), icalSequence: 0,
  });

  // Availability: project end dates and how long people have had free hours.
  const ends: [string, number][] = [['michael.turner@demo.55', 12], ['laura.evans@demo.55', 45], ['ryan.cooper@demo.55', 9], ['john.carter@demo.55', 75]];
  for (const [email, days] of ends) byEmail(email).projectEndDate = dateOnly(days);
  const since: [string, number][] = [['olivia.brown@demo.55', 23], ['chloe.adams@demo.55', 41], ['oliver.scott@demo.55', 17], ['sophie.taylor@demo.55', 6],
    ['james.wilson@demo.55', 11], ['john.carter@demo.55', 4], ['ethan.morris@demo.55', 9], ['grace.hughes@demo.55', 14], ['daniel.harris@demo.55', 8],
    ['thomas.wright@demo.55', 3], ['hannah.lewis@demo.55', 12], ['ryan.cooper@demo.55', 2]];
  for (const [email, days] of since) byEmail(email).availableSince = at(-days);

  return {
    version: DB_VERSION, skills, profiles, clients, requirements, shortlists, interests: [], interviews,
    notifications: [], allocations, availabilityAlerts: [],
    resumes: Object.entries(DEMO_RESUMES).map(([email, data], i) => ({
      profileId: byEmail(email).id, requirementId: null, data: structuredClone(data), createdAt: at(-60 + i), updatedAt: at(-(i + 3)),
    })),
    activity: [{ actorId: paul.id, requirementId: dotnetLead.id, message: `Requirement posted: ${dotnetLead.title}`, createdAt: dotnetLead.createdAt }],
  };
}
