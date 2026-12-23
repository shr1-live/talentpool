/** The guided tours: one ordered list of screens per role. Copy is short and matches what each screen offers. */
export interface TourStep {
  /** Route this step lives on, without query string. */
  path: string;
  /** Optional query string for the Next/Back jump, e.g. the notifications tab of Account. */
  query?: Record<string, string>;
  title: string;
  text: string;
  /** Optional: value of a data-guide attribute to ring on the page when present. */
  target?: string;
}

export type TourKey = 'candidate' | 'sales' | 'manager' | 'admin';

export const TOURS: Record<TourKey, TourStep[]> = {
  candidate: [
    { path: '/candidate/overview', title: 'Your overview', text: 'This is your summary: matches, next interview and profile strength. Aim for 90% or more, and keep Free hours and Open to new projects current so you are matched correctly.' },
    { path: '/candidate/profile', title: 'My profile', text: 'Upload a resume so your skills are read for you, then add skills, hours booked, current project and end date. Choose your manager and project too. Press Save in the bar at the bottom.', target: 'profile-save' },
    { path: '/candidate/resume', title: 'Resume', text: 'Build one master resume, or upload one. Fill in the summary, skills, roles and certifications, then Save as PDF or Word in the same standard layout.' },
    { path: '/candidate/opportunities', title: 'Opportunities', text: 'Open roles ranked against your profile. Open one to see matching and missing skills, then press "I\'m interested". Sales is told straight away.' },
    { path: '/candidate/interviews', title: 'Interviews', text: 'Answer every invite: Accept, Decline, or ask for another time with a reason. Add accepted ones to your calendar. Results show here afterwards.' },
    { path: '/candidate/account', query: { s: 'notifications' }, title: 'Account', text: 'Choose which notifications you get in the app and by email, and pick the 55 or Industry look.' },
  ],
  sales: [
    { path: '/sales/dashboard', title: 'Overview', text: 'Yellow buttons are waiting for you. Pick any number to see its chart and the people behind it, then press a person or role to go and work on it. The period is at the top right.' },
    { path: '/sales/requirements', title: 'Requirements', text: 'Post a role: title, client and must-have skills, plus the job description. "Post and rank" scores everyone and notifies the top 3 matches.' },
    { path: '/sales/ranked', title: 'Ranked profiles', text: 'Choose the requirement, read each score, then Shortlist people. Not sure someone is free? Press Ask lead and their lead answers with one tap.' },
    { path: '/sales/pool', title: 'Talent pool', text: 'Search everyone by skill and free hours. Ask lead to check availability, or Schedule to book an interview. Open a portfolio for projects and history.' },
    { path: '/sales/invites', title: 'Interviews and invites', text: 'Create a group or individual interview and send invites. Watch replies, then mark who appeared, add ratings and record the result.' },
    { path: '/sales/approvals', title: 'Approvals', text: 'Your availability questions to team leads live here. Approving adds the person to the shortlist. You can remind or withdraw a request still open.' },
    { path: '/sales/reports', title: 'Reports', text: 'Choose a period and export the pool, pipeline or interviews as CSV.' },
  ],
  manager: [
    { path: '/sales/dashboard', title: 'Overview', text: 'Pick any number to see its chart and the people behind it, then press a person or role to open it. The period is at the top right.' },
    { path: '/sales/team', title: 'Team', text: 'Your reporting structure and every candidate. Use Add people to bring someone in, Edit a team member to update their details, and add or remove resources from your pool.', target: 'team-add' },
    { path: '/sales/approvals', title: 'Approvals', text: 'When Sales asks if someone is free, answer here with one tap. Approve or Decline, and Sales hears straight away. The email and Teams card work too.' },
    { path: '/sales/pool', title: 'Talent pool', text: 'Search everyone by skill and free hours, see interviews attended and coming up, and open a portfolio for projects and history.' },
    { path: '/sales/reports', title: 'Reports', text: 'Choose a period and export the pool, pipeline or interviews as CSV.' },
    { path: '/sales/account', query: { s: 'notifications' }, title: 'Account', text: 'Under "Who you report to" choose your own manager or team lead, and set which notifications you want.' },
  ],
  admin: [
    { path: '/sales/dashboard', title: 'Overview', text: 'Pick any number to see its chart and the people behind it, across the whole company.' },
    { path: '/sales/team', title: 'Team', text: 'The reporting structure and every candidate. Add people, edit team members, and add or remove resources.' },
    { path: '/sales/admin', title: 'Admin', text: 'People who asked for Sales or Manager access are at the top of Users. Change a role or turn an account off there too. Merge duplicate clients and skills.' },
    { path: '/sales/reports', title: 'Reports', text: 'Choose a period and export the pool, pipeline or interviews as CSV.' },
  ],
};
