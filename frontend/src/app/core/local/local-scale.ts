// Load-test data for the browser data source: same generator as database/seed/scale_seed.sql.
// 300 extra candidates, 120 of them with 20+ hours free. Remove with removeScalePeople().
import { Db, DbProfile, TEST_PASSWORD_HASH, newId } from './seed';

const FIRSTS = ['Aarav', 'Olivia', 'Liam', 'Priya', 'Noah', 'Emma', 'Arjun', 'Ava', 'Ethan', 'Isha', 'Lucas', 'Mia', 'Rohan', 'Sophia', 'Leo', 'Ananya', 'Jack', 'Zara', 'Oscar', 'Kavya', 'Harry', 'Grace', 'Kabir', 'Chloe', 'Ryan', 'Nina', 'Dev', 'Lily', 'Adam', 'Meera'];
const LASTS = ['Smith', 'Patel', 'Jones', 'Sharma', 'Brown', 'Khan', 'Taylor', 'Iyer', 'Wilson', 'Gupta', 'Evans', 'Nair', 'Walker', 'Reddy', 'Wright', 'Mehta', 'Hall', 'Das', 'Green', 'Kapoor', 'Hughes', 'Rao', 'Clarke', 'Singh', 'Lewis', 'Bose', 'Scott', 'Joshi', 'Turner', 'Menon'];
const PLACES = ['Gurugram', 'London', 'Stockholm', 'Dubai', 'Bengaluru', 'Manchester', 'Pune', 'Leeds', 'Edinburgh', 'Noida'];
const STACKS: [string, string[]][] = [
  ['Full-Stack Developer', ['angular', 'dotnet-core', 'sql-server', 'typescript', 'csharp']],
  ['Front-End Engineer', ['react', 'typescript', 'nextjs', 'redux', 'jest']],
  ['Data Engineer', ['python', 'spark', 'sql', 'airflow', 'databricks']],
  ['Java Developer', ['java', 'spring-boot', 'kafka', 'postgresql', 'docker']],
  ['DevOps Engineer', ['azure', 'kubernetes', 'terraform', 'docker', 'github-actions']],
  ['QA Automation Engineer', ['playwright', 'api-testing', 'selenium', 'azure-devops', 'typescript']],
  ['Node.js Developer', ['nodejs', 'express', 'mongodb', 'typescript', 'aws']],
  ['Mobile Developer', ['flutter', 'react-native', 'kotlin', 'swift', 'firebase']],
  ['AI Engineer', ['python', 'llm-agents', 'langchain', 'fastapi', 'azure']],
  ['.NET Developer', ['dotnet-core', 'csharp', 'azure', 'ef-core', 'web-api']],
];
const HUES = ['#D4DBFF', '#E6E9FB', '#FFEDA9', '#F1EBFF'];
export const SCALE_DOMAIN = '@scale.55';

export function addScalePeople(db: Db, count = 300, available = 120): number {
  removeScalePeople(db);
  const day = 86_400_000, now = Date.now();
  const sid = new Map(db.skills.map(s => [s.slug, s.id]));
  for (let n = 1; n <= count; n++) {
    const [title, slugs] = STACKS[n % 10];
    const booked = n <= available ? [0, 0, 8, 16, 20][n % 5] : [24, 32, 36, 40, 40][n % 5];
    const p: DbProfile = {
      id: newId(), email: `person.${String(n).padStart(3, '0')}${SCALE_DOMAIN}`, fullName: `${FIRSTS[(n * 7) % 30]} ${LASTS[(n * 13) % 30]}`,
      role: 'candidate', title, yearsExperience: 1 + (n * 37) % 14, location: PLACES[(n * 3) % 10],
      currentProject: booked > 0 ? `Client project ${1 + n % 40}` : null, projectRole: booked > 0 ? title : null, hoursBooked: booked,
      openToWork: true, notifyInApp: true, notifyEmail: false, resumeFileName: null, resumeUpdatedAt: null, avatarHue: HUES[n % 4],
      has: slugs.map(s => sid.get(s)).filter((x): x is number => x !== undefined), learning: [],
      createdAt: new Date(now - (30 + n % 300) * day).toISOString(), updatedAt: new Date(now - (n % 90) * day).toISOString(),
      passwordHash: TEST_PASSWORD_HASH, active: true, lastNudgedAt: null,
      availableSince: booked <= 20 ? new Date(now - (n % 60) * day).toISOString() : null,
      projectEndDate: booked > 20 && n % 4 === 0 ? new Date(now + (n % 45) * day).toISOString().slice(0, 10) : null,
    };
    db.profiles.push(p);
  }
  return count;
}

export function removeScalePeople(db: Db): number {
  const ids = new Set(db.profiles.filter(p => p.email.endsWith(SCALE_DOMAIN)).map(p => p.id));
  db.profiles = db.profiles.filter(p => !ids.has(p.id));
  return ids.size;
}

export const scaleCount = (db: Db) => db.profiles.filter(p => p.email.endsWith(SCALE_DOMAIN)).length;
