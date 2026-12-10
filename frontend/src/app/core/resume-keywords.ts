import { ResumeKeyword } from './models';

/**
 * Ways of working that job descriptions ask for and resumes should show, beyond the skills taxonomy.
 * Each entry is the label shown to the candidate and the lower-case phrases that count as a mention.
 * Same list as backend/src/TalentPool.Api/Services/ResumeKeywords.cs.
 */
export const PRACTICE_TERMS: [string, string[]][] = [
  ['REST APIs', ['rest api', 'rest apis', 'restful', 'rest and graphql', 'over rest']],
  ['Microservices', ['microservice', 'microservices', 'well-tested services', 'into services', 'six services']],
  ['Unit testing', ['unit test', 'unit tests', 'unit testing', 'jest', 'xunit', 'testing library']],
  ['Integration testing', ['integration test', 'integration tests', 'integration testing']],
  ['CI/CD', ['ci/cd', 'continuous integration', 'continuous delivery', 'devops pipelines', 'github actions', 'release pipeline']],
  ['Agile', ['agile', 'scrum', 'sprint', 'sprints', 'kanban']],
  ['Code review', ['code review', 'code reviews', 'pull request', 'pull requests']],
  ['Team leadership', ['lead a squad', 'lead a team', 'team lead', 'tech lead', 'leading a team', 'lead a squad of', 'led a team']],
  ['Mentoring', ['mentor', 'mentoring', 'mentored', 'coaching']],
  ['Performance tuning', ['performance tuning', 'performance', 'optimis', 'optimiz', 'query time', 'load time']],
  ['Accessibility', ['accessibility', 'accessible', 'wcag', 'a11y', 'screen-reader', 'screen reader']],
  ['Responsive design', ['responsive']],
  ['Data modelling', ['data model', 'model data', 'modelling', 'modeling', 'sql models']],
  ['Streaming', ['streaming', 'real-time', 'event-driven', 'events a day', 'event hubs']],
  ['Monitoring', ['monitoring', 'observability', 'alerting', 'on-call']],
  ['Data quality', ['data quality', 'data-quality']],
  ['Stakeholder management', ['stakeholder', 'product owner', 'business users']],
  ['Dashboards', ['dashboard', 'dashboards']],
  ['Legacy modernisation', ['modernis', 'moderniz', 'monolith', 'migration', 'migrating']],
  ['Security', ['security', 'authentication', 'owasp', 'oauth']],
];

/** The practice terms a job description mentions. */
export function practiceTermsIn(description: string): ResumeKeyword[] {
  const jd = ` ${description.toLowerCase()} `;
  return PRACTICE_TERMS.filter(([, phrases]) => phrases.some(p => jd.includes(p)))
    .map(([term, aliases]) => ({ term, kind: 'term' as const, aliases }));
}
