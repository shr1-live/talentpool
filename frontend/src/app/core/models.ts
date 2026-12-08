// Mirrors backend/src/TalentPool.Api/Contracts/Dtos.cs. Change both together.

export type Role = 'candidate' | 'sales' | 'admin';

export interface Skill { id: number; slug: string; name: string; category: string; }

export interface Profile {
  id: string; email: string; fullName: string; role: Role; title: string | null; yearsExperience: number;
  location: string | null; currentProject: string | null; projectRole: string | null; hoursBooked: number; freeHours: number;
  openToWork: boolean; notifyInApp: boolean; notifyEmail: boolean; resumeFileName: string | null; resumeUpdatedAt: string | null;
  avatarHue: string; skills: string[]; learning: string[]; updatedAt: string;
}

export interface UpdateProfile {
  fullName?: string; title?: string; yearsExperience?: number; location?: string; currentProject?: string; projectRole?: string;
  hoursBooked?: number; openToWork?: boolean; notifyInApp?: boolean; notifyEmail?: boolean; skills?: string[]; learning?: string[];
}

export interface ResumeParseResult { fileName: string; skillsFound: string[]; skillsAdded: string[]; yearsDetected: number | null; profile: Profile; }

export interface Requirement {
  id: string; title: string; shortTitle: string; client: string | null; description: string; minExperience: number; hoursNeeded: number;
  startDate: string | null; status: 'open' | 'on_hold' | 'closed'; autoNotify: boolean; learningCredit: boolean;
  must: string[]; nice: string[]; fromJd: string[]; postedBy: string | null; createdAt: string; topScore: number | null;
  notified: boolean; interviewsScheduled: boolean; shortlistCount: number;
}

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
}

export interface Opportunity {
  requirementId: string; title: string; client: string | null; startDate: string | null; hoursNeeded: number; postedBy: string | null;
  score: number; rank: number; mustHit: string[]; niceHit: string[]; learning: string[]; missing: string[]; freeHours: number;
  note: string | null; noteFrom: string | null; interested: boolean; postedAt: string;
}

export interface Opportunities { matched: Opportunity[]; others: Opportunity[]; }

export interface Participant { profileId: string; name: string; avatarHue: string; attendance: 'pending' | 'appeared' | 'no_show'; outcome: 'pending' | 'selected' | 'rejected'; }

export interface Interview {
  id: string; requirementId: string; title: string; requirementTitle: string; client: string | null; mode: 'group' | 'individual';
  startsAt: string; durationMinutes: number; status: 'scheduled' | 'rescheduled' | 'cancelled' | 'completed';
  previousStartsAt: string | null; meetingUrl: string | null; participants: Participant[];
}

export interface ScheduleInterview { mode: 'group' | 'individual'; startsAt: string; durationMinutes: number; meetingUrl?: string; profileIds?: string[]; title?: string; }

export interface AppNotification {
  id: string; type: 'match' | 'note' | 'invite' | 'reschedule' | 'interest' | 'system'; title: string; body: string;
  requirementId: string | null; interviewId: string | null; from: string | null; read: boolean; createdAt: string;
}

export interface Activity { message: string; at: string; }

export interface PoolEntry {
  profileId: string; name: string; title: string | null; yearsExperience: number; currentProject: string | null; avatarHue: string;
  hoursBooked: number; freeHours: number; openToWork: boolean; skills: string[]; learning: string[]; updatedAt: string; hasResume: boolean;
}

export interface Kpis {
  registeredProfiles: number; availableProfiles: number; openRequirements: number; interviewsScheduled: number; interviewsAppeared: number;
  selected: number; showRate: number; selectionRate: number; avgDaysToShortlist: number;
}
export interface TrendPoint { label: string; scheduled: number; appeared: number; selected: number; }
export interface FunnelStep { label: string; value: number; }
export interface TechRow { skill: string; category: string; demand: number; supply: number; interviews: number; selected: number; status: string; }
export interface ClientRow { client: string; topStack: string; openRequirements: number; interviews: number; appeared: number; selected: number; conversion: number; }
export interface AvailabilityBucket { label: string; count: number; }
export interface Dashboard { period: string; kpis: Kpis; trend: TrendPoint[]; funnel: FunnelStep[]; techStack: TechRow[]; clients: ClientRow[]; availability: AvailabilityBucket[]; }

export interface CandidateOverview {
  profileStrength: number; matchesLast30Days: number; interviewsAppeared: number; selected: number; freeHours: number; openToWork: boolean;
  nextInterview: Interview | null; skillDemand: { skill: string; openRequirements: number }[];
  matchesPerMonth: { label: string; count: number }[];
  history: { date: string; role: string; client: string | null; attendance: string; outcome: string }[];
}

export interface DemoAccount { email: string; fullName: string; role: Role; title: string | null; }
