import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { GuideService } from '../core/guide.service';
import { IconComponent } from '../shared/icon.component';

interface Step { text: string; link?: string; label?: string; }
interface Page { title: string; what: string; steps: Step[]; next?: { link: string; label: string }; }

const CANDIDATE: Record<string, Page> = {
  overview: { title: 'Your overview', what: 'A summary of your matches, interviews and availability.',
    steps: [
      { text: 'Check your profile strength. Aim for 90% or more.', link: '/candidate/profile', label: 'Open my profile' },
      { text: 'Look at Next interview, and your interview journey below the chart.' },
      { text: 'Keep Free hours and Open to new projects up to date so you are matched correctly.' },
    ], next: { link: '/candidate/profile', label: 'Complete my profile' } },
  profile: { title: 'My profile', what: 'This is what Sales sees and what matching uses.',
    steps: [
      { text: 'Upload your resume (PDF, Word or text). Your skills are read from it for you to check.' },
      { text: 'Add the skills you have, and the ones you are learning.' },
      { text: 'Set your hours booked, current project and end date. This decides how you rank.' },
      { text: 'Press Save in the bar at the bottom.' },
    ], next: { link: '/candidate/opportunities', label: 'See opportunities' } },
  opportunities: { title: 'Opportunities', what: 'Open roles, ranked against your profile.',
    steps: [
      { text: 'Open a role to see which skills match and which are missing.' },
      { text: 'Press "I\'m interested" on roles you want. Sales is told straight away.' },
      { text: 'Want to improve your chances? Tailor your resume for the role.', link: '/candidate/resume', label: 'Open resume builder' },
    ], next: { link: '/candidate/interviews', label: 'Go to interviews' } },
  interviews: { title: 'Interviews', what: 'Invites, times and results.',
    steps: [
      { text: 'Answer every invite: Accept, Decline, or ask for another time (give a reason).' },
      { text: 'Add the invite to your calendar with the calendar file.' },
      { text: 'After the interview, your result shows here.' },
    ], next: { link: '/candidate/overview', label: 'Back to overview' } },
  resume: { title: 'Resume builder', what: 'One master resume, plus a tailored copy for any role.',
    steps: [
      { text: 'Fill in the summary, skills, roles (with project, description and tech stack) and certifications.' },
      { text: 'Open a role from Opportunities to make a tailored copy for it.' },
      { text: 'Use Save as PDF or Word. The layout is the same standard format every time.' },
    ], next: { link: '/candidate/opportunities', label: 'Find a role to tailor for' } },
  account: { title: 'Account', what: 'Look, notifications and help.',
    steps: [{ text: 'Choose which notifications you want in the app and by email.' }, { text: 'Pick the 55 or Industry look.' }] },
};

const SALES: Record<string, Page> = {
  dashboard: { title: 'Overview', what: 'Interviews, hires and demand at a glance.',
    steps: [
      { text: 'Pick 30 days, Quarter or Year at the top right.' },
      { text: 'Read the funnel: shortlisted, interviewed, selected, joined.' },
      { text: 'Start a new role.', link: '/sales/requirements', label: 'New requirement' },
    ], next: { link: '/sales/requirements', label: 'Post a requirement' } },
  requirements: { title: 'Requirements', what: 'Post a role and TalentPool ranks everyone for it.',
    steps: [
      { text: 'Enter the role title, client, and must-have skills (type a skill, press Enter).' },
      { text: 'Paste the job description. Skills found in it are added as nice-to-have.' },
      { text: 'Press "Post and rank". The top 3 matches are notified automatically.' },
      { text: 'Use Hold or Close on the right when the role changes.' },
    ], next: { link: '/sales/ranked', label: 'See the ranking' } },
  ranked: { title: 'Ranked profiles', what: 'Everyone, scored for the selected requirement.',
    steps: [
      { text: 'Choose the requirement at the top.' },
      { text: 'Read each score: must-have skills, nice-to-have, experience and free hours.' },
      { text: 'Press Shortlist, or tick people and send a note. Top 3 resumes opens a ready pack.' },
      { text: 'Not sure someone is free? Press Ask lead. Their lead answers with one tap.' },
      { text: 'Press Schedule interviews for the people you want to meet.' },
    ], next: { link: '/sales/invites', label: 'Go to interviews' } },
  pool: { title: 'Talent pool', what: 'Search everyone by skill and free hours.',
    steps: [{ text: 'Filter by skill and free hours. Interviews shows how many each person attended and has coming up.' }, { text: 'Press Ask lead to check someone is free, or Schedule to book an interview.' }, { text: 'Open a portfolio to see projects and interview history.' }], next: { link: '/sales/ranked', label: 'Back to ranking' } },
  invites: { title: 'Interviews', what: 'Invites, replies, feedback and outcomes.',
    steps: [
      { text: 'Create a group or individual interview. A clash with another interview is flagged.' },
      { text: 'Watch the replies: accepted, declined or asked for another time.' },
      { text: 'After the interview, mark who appeared, give ratings and record the result.' },
      { text: 'Move selected people forward to allocation.' },
    ], next: { link: '/sales/reports', label: 'See reports' } },
  reports: { title: 'Reports', what: 'Numbers you can export.',
    steps: [{ text: 'Choose a period.' }, { text: 'Export the pool, pipeline or interviews as CSV.' }] },
  team: { title: 'Team', what: 'Decide who is free, and see how each candidate and Sales person is doing.',
    steps: [
      { text: 'Answer "Needs your decision" first: Approve or Decline is one tap, and Sales hears straight away.' },
      { text: 'Filter candidates by "Interview coming up", "In progress" or "Free 20 h+", and press Schedule to book an interview.' },
      { text: 'Check each Sales person\'s requirements, interviews and selections. Promote someone to manager in Admin > Users.' },
    ], next: { link: '/sales/approvals', label: 'Go to approvals' } },
  approvals: { title: 'Approvals', what: 'Sales asks a team lead to confirm a person is free before proposing them.',
    steps: [
      { text: 'Sales: press Ask lead on Ranked profiles, the Talent pool or Team. Hours and start date come from the requirement.' },
      { text: 'Leads: answer here, from the email, from the Teams card or on a phone. No sign-in is needed from the email.' },
      { text: 'Approving adds the person to the shortlist. Sales can remind or withdraw a request that is still open.' },
    ], next: { link: '/sales/ranked', label: 'Go to ranked profiles' } },
  admin: { title: 'Admin', what: 'Users, clients and skills.',
    steps: [{ text: 'Change a role or turn an account off under Users.' }, { text: 'Merge duplicate clients and skills.' }] },
  account: { title: 'Account', what: 'Look, notifications and help.', steps: [{ text: 'Choose which notifications you want.' }] },
};

/** A short, page-by-page "what to do next" panel. Switched on and off with the Guide toggle in the header. */
@Component({
  selector: 'tp-guide',
  standalone: true,
  imports: [RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (guide.on() && page(); as p) {
      <aside class="guide" aria-label="Guide">
        <div class="guide__head">
          <div><span class="guide__tag"><tp-icon name="info" [size]="14" />Guide</span><h2 class="guide__title">{{ p.title }}</h2><p class="guide__what">{{ p.what }}</p></div>
          <button type="button" class="btn btn--plain btn--sm" (click)="guide.set(false)">Hide guide</button>
        </div>
        <ol class="guide__steps">
          @for (s of p.steps; track $index) {
            <li>{{ s.text }}@if (s.link) { <a [routerLink]="s.link">{{ s.label }}</a>}</li>
          }
        </ol>
        @if (p.next) {<a class="btn btn--secondary btn--sm" [routerLink]="p.next.link">Next: {{ p.next.label }}<tp-icon name="chevron-right" [size]="14" /></a>}
      </aside>
    }
  `,
  styles: [`
    :host { display: block; }
    .guide { max-width: 1192px; width: calc(100% - 88px); margin: 16px auto 0; padding: 16px 20px; background: var(--surface); border: 1px solid var(--hair); border-left: 4px solid var(--primary); border-radius: var(--radius-sm, 8px); display: flex; flex-direction: column; gap: 10px; }
    @media (max-width: 720px) { .guide { width: calc(100% - 32px); } }
    .guide__head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
    .guide__tag { display: inline-flex; align-items: center; gap: 6px; font: 700 11px var(--font-ui); letter-spacing: .06em; text-transform: uppercase; color: var(--primary); }
    .guide__title { margin: 4px 0 2px; font: 700 17px/1.3 var(--font); color: var(--head); }
    .guide__what { margin: 0; color: var(--muted); font-size: 14px; }
    .guide__steps { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 4px; font-size: 14px; color: var(--ink); }
    .guide__steps a { margin-left: 6px; font-weight: 600; }
    .btn { align-self: flex-start; }
  `],
})
export class GuideComponent {
  readonly guide = inject(GuideService);
  private auth = inject(AuthService);
  private router = inject(Router);
  private readonly url = signal(this.router.url);
  private sub = this.router.events.subscribe(() => this.url.set(this.router.url));
  readonly page = computed<Page | null>(() => {
    const seg = this.url().split('?')[0]!.split('/').filter(Boolean);
    const area = seg[0], key = seg[1] ?? '';
    if (area === 'candidate') return CANDIDATE[key] ?? null;
    if (area === 'sales') return SALES[key] ?? null;
    return null;
  });
}
