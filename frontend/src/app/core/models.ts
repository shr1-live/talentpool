// Mirrors backend/src/TalentPool.Api/Contracts/Dtos.cs. Change both together.

export type Role = 'candidate' | 'sales' | 'manager' | 'admin';

export interface Skill { id: number; slug: string; name: string; category: string; }

export interface Profile {
  id: string; email: string; fullName: string; role: Role; title: string | null; yearsExperience: number;
  location: string | null; currentProject: string | null; projectRole: string | null; hoursBooked: number; freeHours: number;
  openToWork: boolean; notifyInApp: boolean; notifyEmail: boolean; resumeFileName: string | null; resumeUpdatedAt: string | null;
  avatarHue: string; skills: string[]; learning: string[]; updatedAt: string;
  projectEndDate: string | null; availableSince: string | null;
  /** Who the person reports to, and the project they are on (ids from the directory lists). */
  managerId?: string | null; projectId?: string | null;
  /** Staff access asked for at sign-up, waiting for an admin. */
  requestedRole?: 'sales' | 'manager' | null;
}

export interface UpdateProfile {
  fullName?: string; title?: string; yearsExperience?: number; location?: string; currentProject?: string; projectRole?: string;
  hoursBooked?: number; openToWork?: boolean; notifyInApp?: boolean; notifyEmail?: boolean; skills?: string[]; learning?: string[];
  /** 'yyyy-mm-dd' to set, '' to clear, omit to leave as is. */
  projectEndDate?: string;
  /** Manager or project id; '' clears; omit to leave as is. */
  managerId?: string; projectId?: string;
  /** A project that isn't listed yet: created and chosen. */
  newProjectName?: string;
}

export interface ResumeParseResult { fileName: string; skillsFound: string[]; skillsAdded: string[]; yearsDetected: number | null; profile: Profile; }

export interface Requirement {
  id: string; title: string; shortTitle: string; client: string | null; description: string; minExperience: number; hoursNeeded: number;
  startDate: string | null; status: 'open' | 'on_hold' | 'closed'; autoNotify: boolean; learningCredit: boolean;
  must: string[]; nice: string[]; fromJd: string[]; postedBy: string | null; createdAt: string; topScore: number | null;
  notified: boolean; interviewsScheduled: boolean; shortlistCount: number;
  closedReason: ClosedReason | null; closedAt: string | null;
}

export type ClosedReason = 'filled' | 'cancelled' | 'no_candidates';

export interface CreateRequirement {
  title: string; shortTitle?: string; clientName?: string; description?: string; mustSkills: string[]; niceSkills?: string[];
  minExperience: number; hoursNeeded: number; startDate?: string | null; autoNotify: boolean; learningCredit: boolean;
}

export interface CreateRequirementResult { requirement: Requirement; ranked: number; notified: number; }

export interface Param { label: string; value: string; ratio: number; points: number; max: number; }

export interface Match {
  rank: number; profileId: string; name: string; title: string | null; yearsExperience: number; currentProject: string | null;
  avatarHue: string; total: number; params: Param[]; mustHit: string[]; niceHit: string[]; learning: string[]; missing: string[];
  freeHours: number; shortlisted: boolean; notified: boolean; interested: boolean;
  projectEndDate: string | null; availableSince: string | null;
}

export interface Opportunity {
  requirementId: string; title: string; client: string | null; startDate: string | null; hoursNeeded: number; postedBy: string | null;
  score: number; rank: number; mustHit: string[]; niceHit: string[]; learning: string[]; missing: string[]; freeHours: number;
  note: string | null; noteFrom: string | null; interested: boolean; postedAt: string;
}

export interface Opportunities { matched: Opportunity[]; others: Opportunity[]; }

export type Attendance = 'pending' | 'appeared' | 'no_show';
export type Outcome = 'pending' | 'selected' | 'rejected' | 'on_hold' | 'next_round';
export type OutcomeReason = 'technical' | 'communication' | 'experience' | 'availability' | 'role_closed';
export type Rsvp = 'pending' | 'accepted' | 'declined' | 'reschedule_requested';
export type RsvpReason = 'on_leave' | 'time_clash' | 'project_deadline' | 'not_interested';

/** Ratings and outcomeReason are internal: always null on the candidate's own pages. */
export interface Participant {
  profileId: string; name: string; avatarHue: string; attendance: Attendance; outcome: Outcome;
  rsvp: Rsvp; rsvpReason: RsvpReason | null; techRating: number | null; commRating: number | null;
  outcomeReason: OutcomeReason | null; feedbackAt: string | null;
}

export interface Interview {
  id: string; requirementId: string; title: string; requirementTitle: string; client: string | null; mode: 'group' | 'individual';
  startsAt: string; durationMinutes: number; status: 'scheduled' | 'rescheduled' | 'cancelled' | 'completed';
  previousStartsAt: string | null; meetingUrl: string | null; participants: Participant[]; round: number;
}

export interface ScheduleInterview {
  mode: 'group' | 'individual'; startsAt: string; durationMinutes: number; meetingUrl?: string; profileIds?: string[]; title?: string;
  allowClash?: boolean;
}
export interface Clash { profileId: string; name: string; interviewId: string; title: string; startsAt: string; durationMinutes: number; }
export interface Feedback { attendance?: Attendance; outcome?: Outcome; outcomeReason?: OutcomeReason | null; techRating?: number | null; commRating?: number | null; }
export interface FeedbackDue { interviewId: string; requirementId: string; requirementTitle: string; startsAt: string; round: number; pending: Participant[]; }

export type Stage = 'shortlisted' | 'interview' | 'selected' | 'joined' | 'released';
export interface PipelineEntry {
  profileId: string; name: string; title: string | null; avatarHue: string; stage: Stage; stageChangedAt: string; score: number | null;
  freeHours: number; rsvp: Rsvp | null; lastOutcome: Outcome | null; round: number | null; techRating: number | null; commRating: number | null;
  /** The candidate saved a resume tailored to this requirement. */
  hasResume: boolean;
  /** Keyword coverage of the saved tailored resume, 0–100, or null. */
  resumeScore?: number | null;
}
export interface Allocation { id: string; project: string; hoursPerWeek: number; startDate: string; endDate: string | null; createdAt: string; }

export interface AppNotification {
  id: string; type: 'match' | 'note' | 'invite' | 'reschedule' | 'interest' | 'system' | 'available' | 'reminder' | 'result' | 'rsvp' | 'nudge' | 'closed' | 'approval';
  title: string; body: string;
  requirementId: string | null; interviewId: string | null; from: string | null; read: boolean; createdAt: string;
}

export interface Activity { message: string; at: string; }

export interface PoolEntry {
  profileId: string; name: string; title: string | null; yearsExperience: number; currentProject: string | null; avatarHue: string;
  hoursBooked: number; freeHours: number; openToWork: boolean; skills: string[]; learning: string[]; updatedAt: string; hasResume: boolean;
  projectEndDate: string | null; availableSince: string | null; noShows: number;
  /** Interviews attended, interviews still ahead, and the latest lead approval ('pending', 'approved', 'declined' or null). */
  interviewsAppeared: number; upcomingInterviews: number; approval: ApprovalStatus | null;
}

export interface Kpis {
  registeredProfiles: number; availableProfiles: number; openRequirements: number; interviewsScheduled: number; interviewsAppeared: number;
  selected: number; showRate: number; selectionRate: number; avgDaysToShortlist: number;
  /** Still ahead, missed, and held but nobody recorded who came. Then the same three counts for the period before. */
  upcomingInterviews: number; noShows: number; awaitingResult: number; prevInterviews: number; prevAppeared: number; prevSelected: number;
}
/** scheduled = appeared + noShow + waiting; selected is part of appeared. */
export interface TrendPoint { label: string; scheduled: number; appeared: number; selected: number; noShow: number; waiting: number; }
export interface FunnelStep { label: string; value: number; }
export interface TechRow { skill: string; category: string; demand: number; supply: number; interviews: number; selected: number; status: string; }
export interface ClientRow { client: string; topStack: string; openRequirements: number; interviews: number; appeared: number; selected: number; conversion: number; }
export interface AvailabilityBucket { label: string; count: number; }
export interface Dashboard { period: string; kpis: Kpis; trend: TrendPoint[]; funnel: FunnelStep[]; techStack: TechRow[]; clients: ClientRow[]; availability: AvailabilityBucket[]; attention: Attention[]; }
export interface Attention { kind: 'result_due' | 'new_time' | 'no_shortlist'; count: number; }
export type DashboardMetric = 'interviews' | 'upcoming' | 'attended' | 'hired' | 'open' | 'available';
/** The rows behind one dashboard number; total always equals the number on the card. */
export interface DashboardDetail { metric: DashboardMetric; period: string; total: number; items: DashboardItem[]; }
export interface DashboardItem { title: string; subtitle: string | null; status: string | null; at: string | null; requirementId: string | null; profileId: string | null; value: number | null; }

export interface CandidateOverview {
  profileStrength: number; matchesLast30Days: number; interviewsAppeared: number; selected: number; freeHours: number; openToWork: boolean;
  nextInterview: Interview | null; skillDemand: { skill: string; openRequirements: number }[];
  matchesPerMonth: { label: string; count: number }[];
  history: { date: string; role: string; client: string | null; attendance: string; outcome: string }[];
}

export interface DemoAccount { email: string; fullName: string; role: Role; title: string | null; }

// ---------------------------------------------------------------- portfolio
export interface PortfolioInterview {
  date: string; role: string; client: string | null; round: number; attendance: Attendance; outcome: Outcome;
  techRating: number | null; commRating: number | null; outcomeReason: OutcomeReason | null;
}
/** Short-lived link to a stored resume. fileName comes from the API; contentType only from local data. */
export interface ResumeLink { url: string; fileName?: string | null; contentType?: string | null; }
export interface Portfolio { profile: Profile; allocations: Allocation[]; interviews: PortfolioInterview[]; noShows: number; generatedAt: string; }

// ---------------------------------------------------------------- reports
export interface CountRow { label: string; count: number; }
export interface Report {
  period: string; appeared: number; selected: number; noShows: number; noShowRate: number; avgDaysToSelect: number;
  rejectionReasons: CountRow[]; closedReasons: CountRow[]; declineReasons: CountRow[];
  longestAvailable: { profileId: string; name: string; title: string | null; days: number; freeHours: number }[];
  availableSoon: { profileId: string; name: string; title: string | null; endDate: string; daysLeft: number; currentProject: string | null }[];
  repeatNoShows: CountRow[];
}

// ---------------------------------------------------------------- admin
export interface AdminUser { id: string; name: string; email: string; role: Role; active: boolean; title: string | null; updatedAt: string; linked: boolean; requestedRole?: 'sales' | 'manager' | null; }
export interface AdminClient { id: string; name: string; location: string | null; requirements: number; }
export interface AdminSkill { id: number; slug: string; name: string; category: string; aliases: string[]; people: number; requirements: number; }

/** Labels for fixed values, so every page words them the same way. */
export const LABELS: Record<string, string> = {
  technical: 'Technical skills', communication: 'Communication', experience: 'Experience', availability: 'Availability', role_closed: 'Role closed',
  on_leave: 'On leave', time_clash: 'Time clash', project_deadline: 'Project deadline', not_interested: 'Not interested', 'not given': 'Not given',
  filled: 'Filled', cancelled: 'Cancelled', no_candidates: 'No suitable people',
  shortlisted: 'Shortlisted', interview: 'Interview', selected: 'Selected', joined: 'Joined', released: 'Released',
  pending: 'Pending', accepted: 'Accepted', declined: 'Declined', reschedule_requested: 'New time requested',
  rejected: 'Not selected', on_hold: 'On hold', next_round: 'Next round', appeared: 'Attended', no_show: 'No-show',
  approved: 'Approved', app: 'TalentPool', email: 'Email', teams: 'Teams', mobile: 'Phone',
};
export const label = (key: string | null | undefined) => (key ? LABELS[key] ?? key.replace(/_/g, ' ') : '');

// ---------------------------------------------------------------- resume builder

export interface ResumeRole { company: string; title: string; location: string; start: string; end: string | null; bullets: string[]; /** Standard format: the project name, a short description, the team size and the tech stack of this role. */ project?: string; description?: string; teamSize?: string; tech?: string[]; }
export interface ResumeProject { name: string; tech: string[]; bullets: string[]; }
export interface ResumeEducation { school: string; degree: string; year: string; }
export interface ResumeData {
  headline: string; summary: string; phone: string; links: string[]; skills: string[];
  experience: ResumeRole[]; projects: ResumeProject[]; education: ResumeEducation[]; certifications: string[];
}
export type KeywordKind = 'must' | 'nice' | 'jd' | 'term';
export interface ResumeKeyword { term: string; kind: KeywordKind; aliases: string[]; }
export interface ResumeTarget { requirementId: string; title: string; client: string | null; description: string; keywords: ResumeKeyword[]; }
export interface ResumePerson { profileId: string; fullName: string; email: string; location: string | null; title: string | null; yearsExperience: number; skills: string[]; }
/** A saved resume (master or tailored). `resume` is null when nothing is saved yet: the builder drafts one. */
export interface ResumeDoc { resume: ResumeData | null; updatedAt: string | null; /** Name of the Sales person who last saved it, when it wasn't the candidate. */ editedBy?: string | null; target: ResumeTarget | null; person: ResumePerson; master: ResumeData | null; }
export interface ResumeListItem { requirementId: string | null; title: string; client: string | null; updatedAt: string; }
export interface ResumeAiReview { score: number; strengths: string[]; gaps: string[]; suggestions: string[]; }

// ---------------------------------------------------------------- team (manager view)
export interface TeamMember { id: string; fullName: string; role: Role; title: string | null; requirements: number; openRequirements: number; shortlisted: number; interviews: number; selected: number; joined: number; avgDaysToShortlist: number | null; lastActivity: string | null;
  managerId?: string | null; managerName?: string | null; location?: string | null; yearsExperience?: number; email?: string | null; }
export interface CandidateTrack { id: string; fullName: string; title: string | null; interviews: number; appeared: number; noShows: number; selected: number; rejected: number; inProgress: number; rounds: number; lastInterview: string | null; lastOutcome: string | null; avgTech: number | null; avgComm: number | null; allocations: number;
  upcoming: number; nextInterview: string | null; freeHours: number; currentProject: string | null; projectEndDate: string | null; approval: ApprovalStatus | null;
  hoursBooked: number; projectRole: string | null; yearsExperience: number; location: string | null; openToWork: boolean; skills: string[] | null; availableSince: string | null; email: string | null;
  managerId: string | null; managerName: string | null; projectId: string | null; }
export interface TeamTotals { members: number; openRequirements: number; interviewsInPeriod: number; selections: number; joined: number; noShows: number; selectionRate: number | null; }
export interface Team { totals: TeamTotals; members: TeamMember[]; candidates: CandidateTrack[]; period: string; pendingApprovals: number; }

// ---------------------------------------------------------------- resource approvals
export type ApprovalStatus = 'pending' | 'approved' | 'declined' | 'cancelled';
export type ApprovalChannel = 'app' | 'email' | 'teams' | 'mobile';
/** Sales asks a lead "is this person free?". Carries what the lead needs to answer in one tap. */
export interface Approval {
  id: string; profileId: string; name: string; title: string | null; avatarHue: string; requirementId: string | null; requirementTitle: string | null; client: string | null;
  requestedBy: string | null; approver: string | null; hoursPerWeek: number; startDate: string | null; note: string | null; status: ApprovalStatus; decisionNote: string | null;
  decidedBy: string | null; decidedVia: ApprovalChannel | null; decidedAt: string | null; createdAt: string;
  freeHours: number; hoursBooked: number; currentProject: string | null; projectEndDate: string | null; upcomingInterviews: number; otherPending: number; canDecide: boolean;
  /** The viewer's own one-tap token (leads only): opens the phone view at /a/{token}. */
  myLink?: string | null;
}
export interface CreateApproval { profileIds: string[]; requirementId: string | null; approverId?: string | null; hoursPerWeek?: number | null; startDate?: string | null; note?: string | null; }
export interface Approver { id: string; fullName: string; title: string | null; pending: number; }
export interface ApprovalSummary { toDecide: number; waiting: number; }
export interface ApprovalLink { request: Approval; approverName: string; /** The token this item came from, to answer it on its own. */ token: string; }

// ---------------------------------------------------------------- reporting lines and projects
export interface ManagerOption { id: string; fullName: string; title: string | null; teamSize: number; }
export interface ProjectInfo { id: string; name: string; client: string | null; managerId: string | null; managerName: string | null; status: 'active' | 'closed'; members: number; hoursBooked: number; }
export interface SaveProject { name: string; client?: string | null; managerId?: string | null; status?: 'active' | 'closed'; }
/** A manager edits a candidate. For managerId, projectId and projectEndDate: '' clears, omit to leave as is. */
export interface EditCandidate { managerId?: string; projectId?: string; projectRole?: string; hoursBooked?: number; projectEndDate?: string; title?: string; openToWork?: boolean;
  fullName?: string; yearsExperience?: number; location?: string; skills?: string[]; learning?: string[]; }
/** Someone a manager can edit: a candidate from the tracker, or a Sales person or manager from the team table. */
export type EditablePerson = (CandidateTrack & { kind: 'candidate' }) | { kind: 'member'; id: string; fullName: string; title: string | null; managerId: string | null; location: string | null; yearsExperience: number };

export interface UnassignedPerson { id: string; fullName: string; role: Role; title: string | null; email: string | null; location: string | null; yearsExperience: number; }
export interface AddResource { fullName: string; email?: string; title?: string; location?: string; yearsExperience?: number; hoursBooked?: number; skills?: string[]; projectId?: string; projectRole?: string; }

// ---------------------------------------------------------------- Atlas assistant (docs/ASSIST.md)
/** enabled false: the assistant is not set up, the other fields are null and every control stays hidden. */
export interface AssistToken { enabled: boolean; token: string | null; expiresAt: string | null; apiUrl: string | null; }
