// Starting data for the local data source. Mirrors database/seed/demo_seed.sql: same people, clients,
// open requirements and pipeline, plus 12 months of closed requirements and interviews for the dashboard.
import { CatalogSkill } from './engine';
import { SKILL_SEED } from './skills.data';

export type NotificationType = 'match' | 'note' | 'invite' | 'reschedule' | 'interest' | 'system';

export interface DbProfile {
  id: string; email: string; fullName: string; role: 'candidate' | 'sales' | 'admin'; title: string | null; yearsExperience: number;
  location: string | null; currentProject: string | null; projectRole: string | null; hoursBooked: number; openToWork: boolean;
  notifyInApp: boolean; notifyEmail: boolean; resumeFileName: string | null; resumeUpdatedAt: string | null;
  avatarHue: string; has: number[]; learning: number[]; createdAt: string; updatedAt: string;
  /** SHA-256 of the password for accounts created with "Create account"; demo accounts have none. */
  passwordHash: string | null;
}
export interface DbClient { id: string; name: string; location: string | null; }
export interface DbRequirement {
  id: string; title: string; shortTitle: string; clientId: string | null; description: string; minExperience: number; hoursNeeded: number;
  startDate: string | null; status: 'open' | 'on_hold' | 'closed'; autoNotify: boolean; learningCredit: boolean;
  must: number[]; nice: number[]; fromJd: number[]; createdBy: string | null; createdAt: string;
}
export interface DbParticipant { profileId: string; attendance: 'pending' | 'appeared' | 'no_show'; outcome: 'pending' | 'selected' | 'rejected'; }
export interface DbInterview {
  id: string; requirementId: string; mode: 'group' | 'individual'; title: string; startsAt: string; durationMinutes: number;
  status: 'scheduled' | 'rescheduled' | 'cancelled' | 'completed'; previousStartsAt: string | null; meetingUrl: string | null;
  createdBy: string | null; createdAt: string; participants: DbParticipant[];
}
export interface DbNotification {
  id: string; profileId: string; type: NotificationType; title: string; body: string; requirementId: string | null;
  interviewId: string | null; senderId: string | null; readAt: string | null; createdAt: string;
}
export interface Db {
  version: number;
  skills: CatalogSkill[];
  profiles: DbProfile[];
  clients: DbClient[];
  requirements: DbRequirement[];
  shortlists: { requirementId: string; profileId: string; addedBy: string | null; createdAt: string }[];
  interests: { requirementId: string; profileId: string; createdAt: string }[];
  interviews: DbInterview[];
  notifications: DbNotification[];
  activity: { actorId: string | null; requirementId: string | null; message: string; createdAt: string }[];
}

export const DB_VERSION = 1;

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
  ];
  let added = false;
  for (const [email, fullName, role, title, years, booked, skills] of accounts) {
    if (db.profiles.some(p => p.email === email)) continue;
    const at = new Date().toISOString();
    db.profiles.push({
      id: newId(), email, fullName, role, title, yearsExperience: years, location: 'Gurugram', currentProject: null, projectRole: null,
      hoursBooked: booked, openToWork: true, notifyInApp: true, notifyEmail: false, resumeFileName: null, resumeUpdatedAt: null,
      avatarHue: role === 'sales' ? '#FFEDA9' : '#D4DBFF',
      has: skills.map(slug => db.skills.find(s => s.slug === slug)?.id).filter((id): id is number => id !== undefined),
      learning: [], createdAt: at, updatedAt: at, passwordHash: TEST_PASSWORD_HASH,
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
  ['sagar.j@demo.55', 'Sagar J.', 'sales', 'Sales Lead', 9, 'Gurugram', null, null, 0, '#FFEDA9', [], []],
  ['neha.r@demo.55', 'Neha R.', 'sales', 'Account Manager', 6, 'Stockholm', null, null, 0, '#E3FFF0', [], []],
  ['ankit.sharma@demo.55', 'Ankit Sharma', 'candidate', '.NET Lead', 8, 'Gurugram', 'Retail POS modernisation', 'Tech lead, API layer', 20, '#D4DBFF',
    ['angular', 'dotnet-core', 'sql-server', 'azure', 'csharp', 'web-api', 'ef-core'], ['react', 'kubernetes']],
  ['karan.singh@demo.55', 'Karan Singh', 'candidate', 'Full-Stack Developer', 4, 'Gurugram', 'HR portal revamp', 'Developer', 16, '#E3FFF0',
    ['angular', 'dotnet-core', 'sql-server', 'typescript'], ['azure']],
  ['sneha.kapoor@demo.55', 'Sneha Kapoor', 'candidate', 'Angular Developer', 5, 'Pune', null, null, 0, '#FFEDA9',
    ['angular', 'typescript', 'rxjs', 'ngrx', 'sql-server', 'html-css'], ['dotnet-core']],
  ['rahul.verma@demo.55', 'Rahul Verma', 'candidate', 'Senior .NET Engineer', 10, 'Gurugram', 'Fintech API platform', 'Senior engineer', 32, '#D4DBFF',
    ['dotnet-core', 'csharp', 'sql-server', 'azure', 'azure-devops', 'microservices'], ['angular']],
  ['priya.nair@demo.55', 'Priya Nair', 'candidate', 'Front-End Engineer', 6, 'Bengaluru', 'Martech dashboard', 'Front-end lead', 10, '#E3FFF0',
    ['react', 'typescript', 'nodejs', 'aws', 'nextjs', 'redux'], ['angular']],
  ['arjun.mehta@demo.55', 'Arjun Mehta', 'candidate', 'Data Engineer', 7, 'Gurugram', 'Warehouse migration', 'Data engineer', 20, '#FFEDA9',
    ['python', 'spark', 'sql', 'airflow', 'databricks', 'etl'], ['llm-agents']],
  ['meera.iyer@demo.55', 'Meera Iyer', 'candidate', 'Backend Engineer (Java)', 9, 'Chennai', 'Payments core', 'Backend engineer', 36, '#D4DBFF',
    ['java', 'spring-boot', 'kafka', 'sql', 'microservices', 'postgresql'], ['go']],
  ['vikram.rao@demo.55', 'Vikram Rao', 'candidate', 'Cloud & DevOps Engineer', 6, 'Gurugram', 'Infra uplift', 'DevOps engineer', 24, '#E3FFF0',
    ['azure', 'kubernetes', 'terraform', 'docker', 'dotnet-core', 'github-actions'], ['python']],
  ['aisha.khan@demo.55', 'Aisha Khan', 'candidate', 'MERN Developer', 3, 'Noida', null, null, 0, '#FFEDA9',
    ['mongodb', 'express', 'react', 'nodejs', 'javascript'], ['typescript', 'nestjs']],
  ['dev.patel@demo.55', 'Dev Patel', 'candidate', 'ML Engineer', 5, 'Gurugram', 'Claims triage model', 'ML engineer', 30, '#D4DBFF',
    ['python', 'machine-learning', 'deep-learning', 'llm', 'fastapi'], ['llm-agents', 'databricks']],
  ['lakshmi.r@demo.55', 'Lakshmi R.', 'candidate', 'QA Automation Lead', 8, 'Hyderabad', 'Retail POS modernisation', 'QA lead', 20, '#E3FFF0',
    ['playwright', 'selenium', 'api-testing', 'xunit', 'azure-devops'], ['performance-testing']],
  ['rohan.das@demo.55', 'Rohan Das', 'candidate', 'Java Full-Stack', 5, 'Kolkata', null, null, 8, '#FFEDA9',
    ['java', 'spring-boot', 'hibernate', 'angular', 'mysql'], ['kubernetes']],
  ['fatima.ali@demo.55', 'Fatima Ali', 'candidate', 'Data Analyst', 4, 'Dubai', 'Ops reporting', 'Analyst', 24, '#D4DBFF',
    ['sql', 'power-bi', 'python', 'snowflake'], ['dbt']],
  ['nikhil.jain@demo.55', 'Nikhil Jain', 'candidate', 'Mobile Developer', 6, 'Gurugram', 'Field app', 'Flutter lead', 12, '#E3FFF0',
    ['flutter', 'android', 'react-native', 'nodejs'], ['ios']],
];

const CLIENTS: [string, string][] = [
  ['Retail client', 'London, UK'], ['Fintech client', 'London, UK'], ['Martech client', 'Stockholm, Sweden'],
  ['Logistics client', 'Dubai, UAE'], ['Insurance client', 'Stockholm, Sweden'], ['Healthtech client', 'Gurugram, India'],
];

const HISTORIC_STACKS: [string, string][] = [
  ['angular', 'dotnet-core'], ['react', 'typescript'], ['python', 'spark'], ['java', 'spring-boot'],
  ['azure', 'kubernetes'], ['dotnet-core', 'azure'], ['angular', 'typescript'], ['nodejs', 'mongodb'],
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
  }));
  const byEmail = (email: string) => profiles.find(p => p.email === email)!;
  const sagar = byEmail('sagar.j@demo.55');
  const neha = byEmail('neha.r@demo.55');

  const clients: DbClient[] = CLIENTS.map(([name, location]) => ({ id: newId(), name, location }));
  const client = (name: string) => clients.find(c => c.name === name)!.id;

  const open = (title: string, shortTitle: string, clientName: string, description: string, minExp: number, hours: number, startIn: number,
    by: DbProfile, createdHoursAgo: number, must: string[], nice: string[]): DbRequirement => ({
    id: newId(), title, shortTitle, clientId: client(clientName), description, minExperience: minExp, hoursNeeded: hours,
    startDate: dateOnly(startIn), status: 'open', autoNotify: true, learningCredit: true,
    must: must.map(sid), nice: nice.map(sid), fromJd: [], createdBy: by.id, createdAt: at(0, -createdHoursAgo),
  });
  const dotnetLead = open('Senior Full-Stack Engineer (.NET + Angular)', '.NET + Angular lead', 'Retail client',
    'Lead a squad modernising POS APIs on .NET 8 and an Angular back-office. Azure hosting.', 5, 24, 28, sagar, 2,
    ['angular', 'dotnet-core', 'sql-server'], ['azure']);
  const reactFe = open('React Front-End Developer', 'React front end', 'Martech client',
    'Build dashboards in React and TypeScript with a Node.js BFF.', 3, 20, 35, neha, 24, ['react', 'typescript'], ['nodejs', 'angular']);
  const dataAi = open('Data Engineer, agentic AI pipeline', 'Data engineer, AI', 'Logistics client',
    'Python and Spark pipelines feeding LLM agents. Azure preferred.', 5, 40, 42, sagar, 120, ['python', 'spark', 'sql'], ['llm-agents', 'azure']);

  const requirements: DbRequirement[] = [dotnetLead, reactFe, dataAi];
  const interviews: DbInterview[] = [];
  const candidates = profiles.filter(p => p.role === 'candidate').sort((a, b) => a.email.localeCompare(b.email));

  // 12 months of closed requirements, each with one completed interview round.
  const rnd = mulberry32(55);
  for (let m = 0; m <= 11; m++) {
    const perMonth = 2 + Math.floor(rnd() * 3);
    for (let k = 0; k < perMonth; k++) {
      const stack = HISTORIC_STACKS[Math.floor(rnd() * HISTORIC_STACKS.length)];
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - m, 1));
      const when = new Date(monthStart.getTime() + (Math.floor(rnd() * 26) * 24 + 9 + Math.floor(rnd() * 8)) * 3_600_000);
      if (when > now) continue;
      const name = stack[0].replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      const req: DbRequirement = {
        id: newId(), title: `${name} engineer`, shortTitle: stack[0], clientId: clients[Math.floor(rnd() * clients.length)].id,
        description: 'Historic demo requirement', minExperience: 3 + Math.floor(rnd() * 4), hoursNeeded: 40, startDate: null,
        status: 'closed', autoNotify: false, learningCredit: true, must: [...new Set(stack.map(sid))], nice: [], fromJd: [],
        createdBy: (rnd() < 0.6 ? sagar : neha).id, createdAt: new Date(when.getTime() - 10 * 86_400_000).toISOString(),
      };
      requirements.push(req);
      const participants: DbParticipant[] = [];
      const n = 2 + Math.floor(rnd() * 3);
      for (let j = 0; j < n; j++) {
        const p = candidates[Math.floor(rnd() * candidates.length)];
        const r = rnd();
        if (participants.some(x => x.profileId === p.id)) continue;
        participants.push({
          profileId: p.id,
          attendance: r < 0.8 ? 'appeared' : 'no_show',
          outcome: r < 0.3 ? 'selected' : r < 0.8 ? 'rejected' : 'pending',
        });
      }
      interviews.push({
        id: newId(), requirementId: req.id, mode: rnd() < 0.6 ? 'group' : 'individual', title: 'Technical round',
        startsAt: when.toISOString(), durationMinutes: 60, status: 'completed', previousStartsAt: null, meetingUrl: null,
        createdBy: req.createdBy, createdAt: req.createdAt, participants,
      });
    }
  }

  // Current pipeline on the .NET + Angular requirement: shortlist and an upcoming group interview.
  const ankit = byEmail('ankit.sharma@demo.55');
  const karan = byEmail('karan.singh@demo.55');
  const upcoming = new Date(dayStart.getTime() + (3 * 24 + 5.5) * 3_600_000).toISOString();
  const shortlists = [ankit, karan].map((p, i) => ({ requirementId: dotnetLead.id, profileId: p.id, addedBy: sagar.id, createdAt: at(0, -1, i) }));
  const groupIv: DbInterview = {
    id: newId(), requirementId: dotnetLead.id, mode: 'group', title: `${dotnetLead.title}: technical round`, startsAt: upcoming,
    durationMinutes: 60, status: 'scheduled', previousStartsAt: null, meetingUrl: null, createdBy: sagar.id, createdAt: at(0, -1),
    participants: [ankit, karan].map(p => ({ profileId: p.id, attendance: 'pending' as const, outcome: 'pending' as const })),
  };
  interviews.push(groupIv);

  return {
    version: DB_VERSION, skills, profiles, clients, requirements, shortlists, interests: [], interviews,
    notifications: [],
    activity: [{ actorId: sagar.id, requirementId: dotnetLead.id, message: `Requirement posted: ${dotnetLead.title}`, createdAt: dotnetLead.createdAt }],
  };
}
