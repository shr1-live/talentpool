import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ago, availability, initials } from '../../core/format';
import { ResumeLink, ManagerOption, ProjectInfo } from '../../core/models';
import { UiService } from '../../core/ui.service';
import { ResumeViewerComponent } from '../../shared/resume-viewer.component';
import { IconComponent, PageHeaderComponent, SkillEditorComponent, SwitchComponent, busyFlag } from '../../shared/ui';

@Component({
    selector: 'tp-candidate-profile',
    imports: [FormsModule, RouterLink, PageHeaderComponent, SkillEditorComponent, SwitchComponent, IconComponent, ResumeViewerComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <div class="page">
      <tp-page-header title="My profile" [subtitle]="updated() ? 'Updated ' + updated() : ''">
        <a class="btn btn--secondary" routerLink="/print/portfolio/me"><tp-icon name="download" [size]="16" />Download portfolio</a>
      </tp-page-header>
      @if (stale()) {<p class="notice notice--warn"><tp-icon name="clock" [size]="16" />Your profile hasn't changed in {{ staleDays() }} days. Check your project, hours and skills so Sales sees the right picture.</p>}

      <div class="split">
        <div class="stack" style="--gap: 20px">
          <section class="card">
            <div class="who">
              <span class="avatar avatar--lg" [style.background]="profile()?.avatarHue ?? '#D4DBFF'">{{ initials(form.fullName || 'You') }}</span>
              <div class="grow"><div class="h2">{{ form.fullName || 'Your name' }}</div><div class="small">{{ form.title || 'Add your title' }} · {{ form.yearsExperience }} yrs@if (form.location) { · {{ form.location }}}</div></div>
            </div>
            <div class="grid" style="--min: 220px; gap: 14px">
              <label class="field">Full name<input class="input" [(ngModel)]="form.fullName" (ngModelChange)="touch()" name="fullName"></label>
              <label class="field">Title<input class="input" [(ngModel)]="form.title" (ngModelChange)="touch()" name="title" placeholder="e.g. .NET Lead"></label>
              <label class="field">Years of experience<input class="input" type="number" min="0" max="50" step="0.5" [(ngModel)]="form.yearsExperience" (ngModelChange)="touch()" name="years"></label>
              <label class="field">Location<input class="input" [(ngModel)]="form.location" (ngModelChange)="touch()" name="location" placeholder="e.g. Gurugram"></label>
            </div>
          </section>

          <section class="card">
            <h2 class="h2">Skills</h2>
            <tp-skill-editor [(skills)]="skills" (skillsChange)="touch()" [suggestions]="catalog()" label="Skills" placeholder="Add a skill and press Enter" />
            <h2 class="h2" style="font-size:16px">Learning <span class="field__hint">(earns part credit in matching)</span></h2>
            <tp-skill-editor variant="learning" [(skills)]="learning" (skillsChange)="touch()" [suggestions]="catalog()" label="Learning" placeholder="e.g. Kubernetes, then Enter" />
          </section>

          <section class="card">
            <h2 class="h2">Manager and project</h2>
            <div class="grid" style="--min: 220px; gap: 14px">
              <label class="field">Your manager or team lead
                <select class="select" [(ngModel)]="managerId" (ngModelChange)="touch()" name="manager">
                  <option value="">Not set</option>
                  @for (m of managers(); track m.id) {<option [value]="m.id">{{ m.fullName }}{{ m.title ? ' · ' + m.title : '' }}</option>}
                </select>
              </label>
              <label class="field">Project you're on
                <select class="select" [(ngModel)]="projectId" (ngModelChange)="pickProject($event)" name="project">
                  <option value="">Not on a project</option>
                  @for (pr of projects(); track pr.id) {<option [value]="pr.id">{{ pr.name }}{{ pr.client ? ' · ' + pr.client : '' }}{{ pr.managerName ? ' (' + pr.managerName + ')' : '' }}</option>}
                  <option value="new">Not listed: add a project</option>
                </select>
              </label>
              @if (projectId === 'new') {
                <label class="field">New project name<input class="input" [(ngModel)]="newProject" (ngModelChange)="touch()" name="newProject" maxlength="120" placeholder="e.g. Retail POS modernisation"></label>
              }
              <label class="field">Your role<input class="input" [(ngModel)]="form.projectRole" (ngModelChange)="touch()" name="projectRole" placeholder="e.g. Tech lead, API layer"></label>
              <label class="field">Project ends <span class="field__hint">(optional, so Sales knows when you're free)</span><input class="input" type="date" [(ngModel)]="form.projectEndDate" (ngModelChange)="touch()" name="projectEnd"></label>
            </div>
            <div class="hours">
              <div class="field__row"><label class="field" for="hours" style="width:auto">Hours booked per week</label><span class="hours__val num">{{ form.hoursBooked }} / 40 h</span></div>
              <input id="hours" type="range" min="0" max="40" step="2" [(ngModel)]="form.hoursBooked" (ngModelChange)="touch()" name="hours">
              <div class="row row--between">
                <span class="chip" [class.chip--good]="40 - form.hoursBooked >= 16" [class.chip--warn]="40 - form.hoursBooked < 16">{{ 40 - form.hoursBooked }} h free</span>
                <span class="small">{{ availability(40 - form.hoursBooked, form.openToWork) }}</span>
              </div>
            </div>
            <tp-switch label="Open to new projects" help="Turn off to pause matching" [(checked)]="form.openToWork" (changed)="touch()" />
          </section>
        </div>

        <div class="stack" style="--gap: 20px">
          <section class="card">
            <h2 class="h2">Resume</h2>
            @if (profile()?.resumeFileName; as name) {
              <div class="file">
                <span class="file__icon"><tp-icon name="file" [size]="20" /></span>
                <div class="grow"><div class="strong" style="overflow-wrap:anywhere">{{ name }}</div><div class="tiny">Updated {{ ago(profile()!.resumeUpdatedAt!) }}</div></div>
                <button type="button" class="icon-btn" aria-label="View resume" (click)="openResume()"><tp-icon name="eye" [size]="18" /></button>
              </div>
            }
            <label class="drop" [class.drop--busy]="uploading()">
              <span class="drop__icon"><tp-icon name="upload" [size]="20" /></span>
              <span class="strong">{{ uploading() ? 'Reading your resume…' : profile()?.resumeFileName ? 'Replace resume' : 'Upload your resume' }}</span>
              <span class="tiny">PDF, DOCX or TXT · up to 5 MB</span>
              <input type="file" accept=".pdf,.docx,.txt" class="sr-only" (change)="upload($event)" [disabled]="uploading()">
            </label>
            @if (parsed(); as p) {<p class="notice notice--good" role="status"><tp-icon name="sparkle" [size]="16" />{{ p }}</p>}
          </section>

          <section class="card">
            <h2 class="h2">Notifications</h2>
            <tp-switch label="In-app" help="Bell and live pop-ups" [(checked)]="form.notifyInApp" (changed)="touch()" />
            <tp-switch label="Email" [help]="profile()?.email ?? ''" [(checked)]="form.notifyEmail" (changed)="touch()" />
          </section>
        </div>
      </div>
    </div>

    @if (dirty()) {
      <div class="savebar" role="region" aria-label="Unsaved changes">
        <div class="savebar__in">
          <span class="strong">Unsaved changes</span>
          <div class="row">
            <button type="button" class="btn btn--ghost" (click)="reset()">Discard</button>
            <button type="button" class="btn btn--primary" data-guide="profile-save" [disabled]="flag.busy()" (click)="save()">{{ flag.busy() ? 'Saving…' : 'Save changes' }}</button>
          </div>
        </div>
      </div>
    }
    <tp-resume-viewer [link]="resumeLink()" [name]="profile()?.fullName ?? 'me'" (closed)="resumeLink.set(null)" />
  `,
    styles: [`
    .who { display: flex; align-items: center; gap: 14px; padding-bottom: 4px; }
    .hours { display: flex; flex-direction: column; gap: 6px; }
    .hours__val { font: 700 14px var(--font-ui); color: var(--head); }
    .file { display: flex; align-items: center; gap: 12px; padding: 12px; background: var(--surface-2); border-radius: var(--r-control); }
    .file__icon { width: 40px; height: 40px; display: inline-flex; align-items: center; justify-content: center; border-radius: var(--r-control); background: var(--tint); color: var(--link); }
    .drop { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; min-height: 140px; padding: 20px; border: 1.5px dashed var(--input-border); border-radius: var(--r-control); text-align: center; cursor: pointer; transition: border-color 140ms ease, background 140ms ease; }
    .drop:hover { border-color: var(--primary); background: var(--tint); }
    .drop:focus-within { outline: 3px solid color-mix(in srgb, var(--primary) 40%, transparent); }
    .drop__icon { width: 44px; height: 44px; display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; background: var(--tint); color: var(--link); }
    :host-context([data-theme='ff55']) .drop__icon { border-radius: 0; }
    .drop--busy { opacity: .6; cursor: progress; }
    .savebar { position: fixed; left: var(--rail-w); right: 0; bottom: var(--dock-h); z-index: 35; background: var(--nav-bg); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px); border-top: 1px solid var(--hair); animation: up .2s ease-out; }
    .savebar__in { max-width: 1280px; margin: 0 auto; padding: 12px 24px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    @keyframes up { from { transform: translateY(100%); } }
  `]
})
export class CandidateProfileComponent implements OnInit {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private ui = inject(UiService);
  readonly flag = busyFlag();
  readonly profile = this.auth.profile;
  readonly catalog = signal<string[]>([]);
  readonly dirty = signal(false);
  readonly uploading = signal(false);
  readonly parsed = signal<string | null>(null);
  readonly staleDays = computed(() => { const u = this.profile()?.updatedAt; return u ? Math.floor((Date.now() - new Date(u).getTime()) / 86400_000) : 0; });
  readonly stale = computed(() => this.staleDays() >= 60);
  readonly updated = computed(() => (this.profile()?.updatedAt ? ago(this.profile()!.updatedAt) : ''));
  readonly ago = ago;
  readonly availability = availability;
  readonly initials = initials;

  form = { fullName: '', title: '', yearsExperience: 0, location: '', currentProject: '', projectRole: '', hoursBooked: 0, openToWork: true, notifyInApp: true, notifyEmail: true, projectEndDate: '' };
  skills: string[] = [];
  learning: string[] = [];
  readonly managers = signal<ManagerOption[]>([]);
  readonly projects = signal<ProjectInfo[]>([]);
  managerId = '';
  projectId = '';
  newProject = '';

  pickProject(id: string) {
    this.touch();
    // A project owned by a manager fills in the manager when none is chosen yet.
    const owner = this.projects().find(p => p.id === id)?.managerId;
    if (!this.managerId && owner) this.managerId = owner;
  }
  readonly resumeLink = signal<ResumeLink | null>(null);

  ngOnInit() {
    this.api.skills().subscribe({ next: s => this.catalog.set(s.map(x => x.name)), error: () => {} });
    this.api.managers().subscribe({ next: m => this.managers.set(m), error: () => {} });
    this.api.activeProjects().subscribe({ next: p => this.projects.set(p), error: () => {} });
    this.reset();
    this.auth.loadProfile().then(() => this.reset()).catch(() => {});
  }

  touch() { this.dirty.set(true); }

  reset() {
    const p = this.profile();
    if (!p) return;
    this.form = {
      fullName: p.fullName, title: p.title ?? '', yearsExperience: p.yearsExperience, location: p.location ?? '',
      currentProject: p.currentProject ?? '', projectRole: p.projectRole ?? '', hoursBooked: p.hoursBooked,
      openToWork: p.openToWork, notifyInApp: p.notifyInApp, notifyEmail: p.notifyEmail, projectEndDate: p.projectEndDate ?? '',
    };
    this.skills = [...p.skills];
    this.learning = [...p.learning];
    this.managerId = p.managerId ?? '';
    this.projectId = p.projectId ?? '';
    this.newProject = '';
    this.dirty.set(false);
  }

  async save() {
    await this.flag.run(async () => {
      try {
        if (this.projectId === 'new' && !this.newProject.trim()) { this.ui.fail('Type the new project name, or pick one from the list.'); return; }
        const { currentProject: _free, ...rest } = this.form;
        const project = this.projectId === 'new' ? { newProjectName: this.newProject.trim() } : { projectId: this.projectId };
        const p = await firstValueFrom(this.api.updateProfile({ ...rest, yearsExperience: Number(this.form.yearsExperience), hoursBooked: Number(this.form.hoursBooked), skills: this.skills, learning: this.learning, managerId: this.managerId, ...project }));
        if (this.projectId === 'new') this.api.activeProjects().subscribe({ next: list => this.projects.set(list) });
        this.auth.profile.set(p);
        this.reset();
        this.ui.say('Saved. Sales sees your changes now.');
      } catch (e) { this.ui.fail(this.ui.errorText(e)); }
    });
  }

  upload(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { this.ui.fail('That file is over 5 MB.'); return; }
    this.uploading.set(true);
    this.parsed.set(null);
    this.api.uploadResume(file).subscribe({
      next: r => {
        this.uploading.set(false);
        this.auth.profile.set(r.profile);
        this.reset();
        this.parsed.set(r.skillsAdded.length
          ? `Found ${r.skillsFound.length} skills and added ${r.skillsAdded.join(', ')}.`
          : `Found ${r.skillsFound.length} skills, all already on your profile.`);
      },
      error: e => { this.uploading.set(false); this.ui.fail(this.ui.errorText(e)); },
    });
  }

  openResume() {
    this.api.myResumeUrl().subscribe({ next: r => this.resumeLink.set({ ...r, url: this.api.absolute(r.url) }), error: e => this.ui.fail(this.ui.errorText(e, 'Resume not found.')) });
  }
}
