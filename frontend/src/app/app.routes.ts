import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { AuthService, guestGuard, roleGuard } from './core/auth.service';
import { ShellComponent } from './layout/shell.component';

export const routes: Routes = [
  // One-tap approval page from email or a phone: no sign-in, the token in the link says who is answering.
  { path: 'a/:tokens', loadComponent: () => import('./features/approvals/approve-link.component').then(m => m.ApproveLinkComponent), title: 'Approve · 55 TalentPool' },
  { path: 'login', canActivate: [guestGuard], loadComponent: () => import('./features/auth/login.component').then(m => m.LoginComponent), title: 'Sign in · 55 TalentPool' },
  {
    path: 'candidate',
    component: ShellComponent,
    canActivate: [roleGuard('candidate')],
    children: [
      { path: 'overview', loadComponent: () => import('./features/candidate/overview.component').then(m => m.CandidateOverviewComponent), title: 'Overview · 55 TalentPool' },
      { path: 'profile', loadComponent: () => import('./features/candidate/profile.component').then(m => m.CandidateProfileComponent), title: 'My profile · 55 TalentPool' },
      { path: 'opportunities', loadComponent: () => import('./features/candidate/opportunities.component').then(m => m.OpportunitiesComponent), title: 'Opportunities · 55 TalentPool' },
      { path: 'interviews', loadComponent: () => import('./features/candidate/interviews.component').then(m => m.MyInterviewsComponent), title: 'Interviews · 55 TalentPool' },
      { path: 'resume', loadComponent: () => import('./features/candidate/resume-builder.component').then(m => m.ResumeBuilderComponent), title: 'Resume builder · 55 TalentPool' },
      { path: 'resume/:requirementId', loadComponent: () => import('./features/candidate/resume-builder.component').then(m => m.ResumeBuilderComponent), title: 'Tailored resume · 55 TalentPool' },
      { path: 'account', loadComponent: () => import('./features/account/account.component').then(m => m.AccountComponent), title: 'Account · 55 TalentPool' },
      { path: '', pathMatch: 'full', redirectTo: 'overview' },
    ],
  },
  {
    path: 'sales',
    component: ShellComponent,
    canActivate: [roleGuard('sales')],
    children: [
      { path: 'dashboard', loadComponent: () => import('./features/sales/dashboard.component').then(m => m.SalesDashboardComponent), title: 'Overview · 55 TalentPool' },
      // Requirements are posted by Sales only: managers go to Team instead.
      { path: 'requirements', canActivate: [() => inject(AuthService).role() !== 'manager' || inject(Router).parseUrl('/sales/team')], loadComponent: () => import('./features/sales/requirements.component').then(m => m.RequirementsComponent), title: 'Requirements · 55 TalentPool' },
      { path: 'ranked', loadComponent: () => import('./features/sales/ranked.component').then(m => m.RankedComponent), title: 'Ranked profiles · 55 TalentPool' },
      { path: 'pool', loadComponent: () => import('./features/sales/pool.component').then(m => m.PoolComponent), title: 'Talent pool · 55 TalentPool' },
      { path: 'resume/:requirementId/:profileId', loadComponent: () => import('./features/candidate/resume-builder.component').then(m => m.ResumeBuilderComponent), title: 'Build resume · 55 TalentPool' },
      { path: 'invites', loadComponent: () => import('./features/sales/invites.component').then(m => m.InvitesComponent), title: 'Shortlist and invites · 55 TalentPool' },
      { path: 'approvals', loadComponent: () => import('./features/approvals/approvals.component').then(m => m.ApprovalsComponent), title: 'Approvals · 55 TalentPool' },
      { path: 'team', canActivate: [roleGuard('manager')], loadComponent: () => import('./features/sales/team.component').then(m => m.TeamComponent), title: 'Team · 55 TalentPool' },
      { path: 'reports', loadComponent: () => import('./features/sales/reports.component').then(m => m.ReportsComponent), title: 'Reports · 55 TalentPool' },
      { path: 'admin', canActivate: [roleGuard('admin')], loadComponent: () => import('./features/admin/admin.component').then(m => m.AdminComponent), title: 'Admin · 55 TalentPool' },
      { path: 'account', loadComponent: () => import('./features/account/account.component').then(m => m.AccountComponent), title: 'Account · 55 TalentPool' },
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
    ],
  },
  {
    path: 'print',
    canActivate: [roleGuard()],
    children: [
      { path: 'portfolio/:id', loadComponent: () => import('./features/print/portfolio-print.component').then(m => m.PortfolioPrintComponent), title: 'Portfolio · 55 TalentPool' },
      { path: 'resume/:key', loadComponent: () => import('./features/print/resume-print.component').then(m => m.ResumePrintComponent), title: 'Resume · 55 TalentPool' },
      { path: 'top-resumes/:requirementId', canActivate: [roleGuard('sales')], loadComponent: () => import('./features/print/top-resumes.component').then(m => m.TopResumesComponent), title: 'Top resumes · 55 TalentPool' },
      { path: 'pool', canActivate: [roleGuard('sales')], loadComponent: () => import('./features/print/pool-print.component').then(m => m.PoolPrintComponent), title: 'Talent pool · 55 TalentPool' },
    ],
  },
  { path: '', pathMatch: 'full', redirectTo: 'candidate' },
  { path: '**', redirectTo: '' },
];
