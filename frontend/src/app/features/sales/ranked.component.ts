import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { availabilityBadge, initials } from '../../core/format';
import { Match, ResumeLink } from '../../core/models';
import { onLiveChange } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import { ResumeViewerComponent } from '../../shared/resume-viewer.component';
import { AskLeadComponent, AskPerson } from '../../shared/ask-lead.component';
import { EmptyComponent, IconComponent, LoadingComponent, PageHeaderComponent, RingComponent, SwitchComponent } from '../../shared/ui';
import { RequirementPickerComponent } from './requirement-picker.component';
import { SalesState } from './sales-state.service';

@Component({
  selector: 'tp-ranked',
  standalone: true,
  imports: [FormsModule, RouterLink, PageHeaderComponent, RingComponent, SwitchComponent, LoadingComponent, RequirementPickerComponent, IconComponent, EmptyComponent, ResumeViewerComponent, AskLeadComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <tp-page-header title="Ranked profiles">
        @if (reqId(); as id) {<a class="btn btn--secondary" [routerLink]="['/print/top-resumes', id]"><tp-icon name="file" [size]="16" />Top 3 resumes</a>}
        <a class="btn btn--secondary" routerLink="/sales/invites"><tp-icon name="calendar" [size]="16" />Schedule interviews</a>
      </tp-page-header>

      @if (state.requirements().length) {
        <tp-requirement-picker />

        <div class="toolbar">
          <div class="row" style="gap: 4px 24px">
            <div class="tb-switch"><tp-switch label="Hide fully booked" [(checked)]="hideBooked" (changed)="load()" [compact]="true" /></div>
            <div class="tb-switch"><tp-switch label="Credit learners" [(checked)]="learningCredit" (changed)="load()" [compact]="true" /></div>
          </div>
          <button type="button" class="btn btn--plain btn--sm" [attr.aria-expanded]="showHow()" (click)="showHow.set(!showHow())"><tp-icon name="info" [size]="15" />How scores work</button>
        </div>
        @if (showHow()) {
          <div class="notice notice--tint"><tp-icon name="info" [size]="16" /><div>
            Score out of 100: <b>must-have skills 50</b>, <b>nice-to-have 10</b>, <b>experience 15</b>, <b>free hours 25</b>.
            A skill someone is learning counts ¼ (must-have) or ½ (nice-to-have). Experience and free hours are capped at what the role needs.
            People who paused matching are left out. Ties go to whoever has more free hours.
          </div></div>
        }

        @if (matches(); as list) {
          <div class="stack" style="--gap: 12px">
            @for (m of list.slice(0, shown()); track m.profileId; let first = $first) {
              <article class="card m" [class.card--accent]="first" [attr.data-fit]="fit(m.total)">
                <div class="m__head">
                  <span class="m__rank" [class.m__rank--top]="m.rank <= 3">{{ m.rank }}</span>
                  <span class="avatar" [style.background]="m.avatarHue">{{ initials(m.name) }}</span>
                  <div class="grow">
                    <div class="row" style="gap: 8px">
                      <span class="h3">{{ m.name }}</span>
                      @if (first) {<span class="chip chip--brand">Best match</span>}
                      @if (m.interested) {<span class="chip chip--good"><tp-icon name="sparkle" [size]="12" />Interested</span>}
                      @else if (m.notified) {<span class="chip chip--tint">Notified</span>}
                    </div>
                    <div class="small">{{ m.title ?? 'Candidate' }} · {{ m.yearsExperience }} yrs@if (m.currentProject) { · {{ m.currentProject }}}
                      @if (badge(m); as b) {<span class="chip chip--sm" [class.chip--good]="b.tone === 'good'" [class.chip--tint]="b.tone === 'tint'" [class.chip--warn]="b.tone === 'warn'">{{ b.text }}</span>}
                    </div>
                  </div>
                  <div class="m__score" [attr.aria-label]="m.total + ' percent match'"><tp-ring [value]="m.total" [size]="76" /><div class="m__txt"><span class="m__lbl">Match score</span><span class="m__fit">{{ fitLabel(m.total) }}</span></div></div>
                </div>
                <div class="m__params">
                  @for (p of m.params; track p.label) {
                    <div class="param">
                      <div class="row row--between row--nowrap"><span class="tiny">{{ p.label }}</span><span class="tiny strong">{{ p.value }}</span></div>
                      <div class="track" [class.track--good]="p.ratio >= 0.999" [class.track--low]="p.ratio < 0.5"><span [style.width.%]="p.ratio * 100"></span></div>
                    </div>
                  }
                </div>
                <div class="m__foot">
                  <ul class="chips grow" [attr.aria-label]="'Skill match for ' + m.name">
                    @for (s of m.mustHit.concat(m.niceHit); track s) {<li class="chip chip--good">{{ s }}</li>}
                    @for (s of m.learning; track s) {<li class="chip chip--learn">Learning {{ s }}</li>}
                    @for (s of m.missing; track s) {<li class="chip chip--warn">Missing {{ s }}</li>}
                  </ul>
                  <div class="row" style="gap: 6px">
                    <button type="button" class="btn btn--sm" [class.btn--primary]="m.shortlisted" [class.btn--secondary]="!m.shortlisted" [attr.aria-pressed]="m.shortlisted" (click)="toggleShortlist(m)">
                      <tp-icon [name]="m.shortlisted ? 'check' : 'plus'" [size]="14" />{{ m.shortlisted ? 'Shortlisted' : 'Shortlist' }}
                    </button>
                    <button type="button" class="btn btn--sm btn--secondary" (click)="ask.set([{ profileId: m.profileId, name: m.name }])" [attr.aria-label]="'Ask a lead if ' + m.name + ' is free'"><tp-icon name="check-circle" [size]="14" />Ask lead</button>
                    <label class="check sel"><input type="checkbox" [checked]="selected().has(m.profileId)" (change)="toggleSelect(m.profileId)"> Select</label>
                    <button type="button" class="icon-btn icon-btn--sm" [attr.aria-label]="'Resume of ' + m.name" (click)="viewResume(m)"><tp-icon name="file" [size]="16" /></button>
                  </div>
                </div>
                <div class="m__more">
                  <a class="btn btn--plain btn--sm" [routerLink]="['/print/portfolio', m.profileId]"><tp-icon name="user" [size]="14" />Portfolio</a>
                  <a class="btn btn--plain btn--sm" [routerLink]="['/sales/resume', state.selected()!.id, m.profileId]"><tp-icon name="file" [size]="14" />Build resume for this role</a>
                </div>
              </article>
            } @empty {
              <div class="card"><tp-empty icon="users" title="No profiles to rank yet" text="Profiles appear as people register." /></div>
            }
            @if (list.length > shown()) {
              <div class="more">
                <span class="small">Showing {{ shown() }} of {{ list.length }}. The rest score lower.</span>
                <button type="button" class="btn btn--secondary btn--sm" (click)="shown.set(shown() + 20)">Show 20 more</button>
              </div>
            }
          </div>
        } @else {
          <tp-loading [height]="420" />
        }
      } @else if (state.loaded()) {
        <div class="card"><tp-empty icon="briefcase" title="No requirements yet" text="Post a requirement to see ranked profiles."><a class="btn btn--primary" routerLink="/sales/requirements">Post a requirement</a></tp-empty></div>
      } @else {
        <tp-loading [height]="320" />
      }
    </div>

    @if (selected().size) {
      <div class="notebar" role="region" aria-label="Send a note">
        <div class="notebar__in">
          <span class="strong">{{ selected().size }} selected</span>
          <input class="input grow" [(ngModel)]="note" name="note" placeholder="Add a personal note (optional)" aria-label="Personal note">
          <button type="button" class="btn btn--ghost" (click)="selected.set(newSet())">Clear</button>
          <button type="button" class="btn btn--secondary" (click)="askSelected()"><tp-icon name="check-circle" [size]="15" />Ask lead</button>
          <button type="button" class="btn btn--primary" (click)="sendNote()"><tp-icon name="send" [size]="15" />Notify</button>
        </div>
      </div>
    }
    <tp-resume-viewer [link]="resumeLink()" [name]="resumeName()" (closed)="resumeLink.set(null)" />
    <tp-ask-lead [people]="ask()" [requirementId]="reqId()" (closed)="ask.set([])" (done)="selected.set(newSet())" />
  `,
  styles: [`
    .chip--sm { font-size: 11px; padding: 1px 8px; margin-left: 6px; }
    .link-sm { margin-left: 8px; font: 500 12px var(--font-ui); color: var(--link); }
    .toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; }
    .tb-switch { width: auto; }
    .m { gap: 14px; padding: 18px 20px; border-left: 4px solid var(--hair); }
    .m[data-fit='high'] { border-left-color: var(--good); }
    .m[data-fit='mid'] { border-left-color: var(--primary); }
    .m[data-fit='low'] { border-left-color: var(--warn); }
    .m__score { display: flex; align-items: center; gap: 12px; flex: 0 0 auto; padding: 8px 16px 8px 10px; border-radius: 14px; background: var(--tint); }
    .m__txt { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
    .m__lbl { font: 700 10px var(--font-ui); letter-spacing: .1em; text-transform: uppercase; color: var(--muted); }
    .m__fit { font: 700 12px var(--font-ui); padding: 3px 10px; border-radius: 999px; background: var(--primary); color: var(--on-primary); }
    .m[data-fit='high'] .m__fit { background: var(--good); color: #fff; }
    .m[data-fit='low'] .m__fit { background: var(--warn); color: #3a2a00; }
    .m__more { display: flex; gap: 4px; flex-wrap: wrap; padding-left: 92px; margin-top: -6px; }
    .track--low span { background: var(--warn); }
    .m__head { display: flex; align-items: center; gap: 14px; }
    .m__rank { flex: 0 0 auto; width: 24px; font: 700 18px/1 var(--font); color: var(--faint); text-align: center; }
    .m__rank--top { color: var(--link); }
    .m__params { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px 20px; padding-left: 92px; }
    .param { display: flex; flex-direction: column; gap: 6px; }
    .m__foot { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding-left: 92px; }
    .sel { min-height: 34px; padding: 0 10px; font-size: 13px; }
    .more { display: flex; align-items: center; justify-content: center; gap: 16px; padding: 8px 0 4px; }
    .notebar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 35; background: var(--nav-bg); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px); border-top: 1px solid var(--hair); animation: up .2s ease-out; }
    .notebar__in { max-width: 1240px; margin: 0 auto; padding: 12px 24px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    @keyframes up { from { transform: translateY(100%); } }
    @media (max-width: 760px) {
      .m__params, .m__foot, .m__more { padding-left: 0; }
      .m__params { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
  `],
})
export class RankedComponent {
  private readonly live = onLiveChange(['profiles', 'matches', 'shortlist', 'requirements', 'interest'], () => this.load());
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly state = inject(SalesState);
  readonly matches = signal<Match[] | null>(null);
  readonly selected = signal(new Set<string>());
  readonly showHow = signal(false);
  /** Ranked lists at company size run to hundreds; the first 20 are the ones worth reading. */
  readonly shown = signal(20);
  readonly resumeLink = signal<ResumeLink | null>(null);
  readonly resumeName = signal('');
  readonly reqId = computed(() => this.state.selected()?.id ?? null);
  readonly initials = initials;
  readonly badge = availabilityBadge;
  /** People to ask a lead about; empty when the dialog is closed. */
  readonly ask = signal<AskPerson[]>([]);
  hideBooked = false;
  learningCredit = true;
  note = '';

  constructor() {
    this.state.ensureLoaded();
    effect(() => {
      const id = this.reqId();
      untracked(() => {
        this.learningCredit = this.state.selected()?.learningCredit ?? true;
        this.selected.set(new Set());
        if (id) this.load();
      });
    });
  }

  newSet() { return new Set<string>(); }
  fit(total: number) { return total >= 85 ? 'high' : total >= 65 ? 'mid' : 'low'; }
  fitLabel(total: number) { return total >= 85 ? 'Strong' : total >= 65 ? 'Good' : 'Partial'; }

  load() {
    const id = this.reqId();
    if (!id) return;
    this.matches.set(null);
    this.shown.set(20);
    this.api.matches(id, { learningCredit: this.learningCredit, hideBooked: this.hideBooked }).subscribe({
      next: m => this.matches.set(m),
      error: e => { this.matches.set([]); this.ui.fail(this.ui.errorText(e)); },
    });
  }

  toggleShortlist(m: Match) {
    const id = this.reqId()!;
    const call = m.shortlisted ? this.api.removeFromShortlist(id, m.profileId) : this.api.addToShortlist(id, m.profileId);
    call.subscribe({
      next: () => {
        this.matches.update(list => list?.map(x => x.profileId === m.profileId ? { ...x, shortlisted: !m.shortlisted } : x) ?? null);
        this.ui.say(m.shortlisted ? `${m.name} removed from the shortlist.` : `${m.name} shortlisted.`);
        this.state.refresh(id);
      },
      error: e => this.ui.fail(this.ui.errorText(e)),
    });
  }

  toggleSelect(profileId: string) {
    const next = new Set(this.selected());
    if (next.has(profileId)) next.delete(profileId); else next.add(profileId);
    this.selected.set(next);
  }

  askSelected() {
    const list = this.matches() ?? [];
    this.ask.set(list.filter(m => this.selected().has(m.profileId)).map(m => ({ profileId: m.profileId, name: m.name })));
  }

  sendNote() {
    const ids = [...this.selected()];
    this.api.notify(this.reqId()!, ids, this.note.trim() || undefined).subscribe({
      next: r => { this.ui.say(`Note sent to ${r.sent} ${r.sent === 1 ? 'person' : 'people'}.`); this.note = ''; this.selected.set(new Set()); this.load(); },
      error: e => this.ui.fail(this.ui.errorText(e)),
    });
  }

  viewResume(m: Match) {
    this.api.profileResumeUrl(m.profileId).subscribe({
      next: r => { this.resumeName.set(m.name); this.resumeLink.set({ ...r, url: this.api.absolute(r.url) }); },
      error: () => this.ui.fail(`${m.name} hasn't uploaded a resume yet.`),
    });
  }
}
