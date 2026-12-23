import { passwordError } from './password-policy';
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { SupabaseClient, createClient } from '@supabase/supabase-js';
import { catchError, firstValueFrom, throwError } from 'rxjs';
import { environment } from '../../environments/environment';
import { ApiService } from './api.service';
import { Profile, Role } from './models';
import { isLocal, waitForServer } from './local/data-source';
import { localChangePassword, localRegister, localSignIn } from './local/local-api';

const DEMO_KEY = 'tp.demoEmail';

/**
 * Sign-in state. Ways in:
 *  1. Supabase Auth (email + password, or Microsoft work account) when environment.supabaseUrl is set.
 *  2. Demo accounts (one click, no password) when environment.demoMode is true and the API has Auth:DemoMode=true.
 *  3. Local data (no API reachable): accounts live in this browser; see core/local/local-api.ts.
 * The API identifies the person from the Supabase JWT or the X-Demo-Email header.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private api = inject(ApiService);
  private router = inject(Router);

  readonly supabase: SupabaseClient | null = environment.supabaseUrl && environment.supabaseAnonKey
    ? createClient(environment.supabaseUrl, environment.supabaseAnonKey, { auth: { storage: sessionStore, persistSession: true } })
    : null;

  readonly profile = signal<Profile | null>(null);
  readonly ready = signal(false);
  readonly role = computed<Role | null>(() => this.profile()?.role ?? null);
  readonly isSignedIn = computed(() => this.profile() !== null);

  private token: string | null = null;
  private demoEmail: string | null = readStorage(DEMO_KEY);

  constructor() {
    this.supabase?.auth.onAuthStateChange((_event, session) => {
      this.token = session?.access_token ?? null;
    });
  }

  /** Header values for the HTTP interceptor and SignalR. */
  credentials(): { token: string | null; demoEmail: string | null } {
    return { token: this.token, demoEmail: this.token ? null : this.demoEmail };
  }

  /** Restores a session on page load. */
  async init(): Promise<void> {
    try {
      if (this.supabase) {
        const { data } = await this.supabase.auth.getSession();
        this.token = data.session?.access_token ?? null;
      }
      if (this.token || this.demoEmail) {
        await waitForServer();
        await this.loadProfile();
      }
    } catch (e) {
      // Only a refused sign-in ends the session. A server that is slow or down must not sign anyone out.
      if (e instanceof HttpErrorResponse && (e.status === 401 || e.status === 403)) this.clearLocal();
    } finally {
      this.ready.set(true);
    }
  }

  /** remember = false keeps the session for this browser tab only ("Keep me signed in" unchecked). */
  async signIn(email: string, password: string, remember = true): Promise<void> {
    if (!this.supabase) {
      if (!isLocal()) throw new Error('Email sign-in is not configured. Use a demo account, or set the Supabase keys.');
      await localSignIn(email, password);
      return this.signInDemo(email.trim().toLowerCase());
    }
    writeStorage(REMEMBER_KEY, remember ? '1' : '0');
    const { data, error } = await this.supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(authMessage(error));
    this.token = data.session?.access_token ?? null;
    this.demoEmail = null;
    writeStorage(DEMO_KEY, null);
    await this.loadProfile();
  }

  /** Returns true when the account needs email confirmation before signing in. */
  async register(input: { fullName: string; email: string; password: string; role: 'candidate' | 'sales' | 'manager'; skills: string[] }): Promise<boolean> {
    const weak = passwordError(input.password, { email: input.email, name: input.fullName });
    if (weak) throw new Error(weak);
    if (!this.supabase) {
      if (!isLocal()) throw new Error('Registration needs Supabase. Set NG_SUPABASE_URL and NG_SUPABASE_ANON_KEY.');
      await localRegister(input);
      await this.signInDemo(input.email.trim().toLowerCase());
      return false;
    }
    const { data, error } = await this.supabase.auth.signUp({
      email: input.email,
      password: input.password,
      options: { data: { full_name: input.fullName, role: input.role, app: 'talentpool' } },
    });
    if (error) throw new Error(authMessage(error));
    let session = data.session;
    if (!session) {
      // "Confirm email" is on in Supabase. While testing, TalentPool sign-ups are auto-confirmed (migration 0012), so signing in works at once.
      // After go-live this fails with "Email not confirmed" and the person is asked to check their email.
      session = (await this.supabase.auth.signInWithPassword({ email: input.email, password: input.password })).data.session;
    }
    if (!session) return true;
    this.token = session.access_token;
    await this.loadProfile();
    if (input.skills.length && input.role === 'candidate') {
      this.profile.set(await firstValueFrom(this.api.updateProfile({ skills: input.skills })));
    }
    return false;
  }

  async signInWithMicrosoft(): Promise<void> {
    if (!this.supabase) throw new Error('Microsoft sign-in needs Supabase with the Azure provider enabled.');
    const { error } = await this.supabase.auth.signInWithOAuth({ provider: 'azure', options: { scopes: 'email', redirectTo: location.origin } });
    if (error) throw new Error(error.message);
  }

  async sendPasswordReset(email: string): Promise<void> {
    if (!this.supabase) throw new Error(isLocal() ? 'Password reset needs the API. With local data, create a new account instead.' : 'Password reset needs Supabase.');
    const { error } = await this.supabase.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/login` });
    if (error) throw new Error(error.message);
  }

  /** Checks the current password, then sets a new one. */
  async changePassword(current: string, next: string): Promise<void> {
    const email = this.profile()?.email;
    if (!email) throw new Error('Sign in again.');
    const bad = passwordError(next, { email, name: this.profile()?.fullName });
    if (bad) throw new Error(bad);
    if (!this.supabase) {
      if (!isLocal()) throw new Error('Demo accounts have no password to change.');
      return localChangePassword(email, current, next);
    }
    const check = await this.supabase.auth.signInWithPassword({ email, password: current });
    if (check.error) throw new Error('Your current password is not right.');
    const { error } = await this.supabase.auth.updateUser({ password: next });
    if (error) throw new Error(error.message);
  }

  /** Signs out on every device (revokes all refresh tokens), not just this browser. */
  async signOutEverywhere(): Promise<void> {
    await this.supabase?.auth.signOut({ scope: 'global' });
    this.clearLocal();
    await this.router.navigateByUrl('/login');
  }

  async signInDemo(email: string): Promise<void> {
    this.token = null;
    this.demoEmail = email;
    writeStorage(DEMO_KEY, email);
    await this.loadProfile();
  }

  async signOut(): Promise<void> {
    await this.supabase?.auth.signOut();
    this.clearLocal();
    await this.router.navigateByUrl('/login');
  }

  /** The API refused the session (expired, or the account was turned off): back to sign-in, once. */
  expired() {
    if (!this.profile()) return;
    this.clearLocal();
    void this.router.navigateByUrl('/login?ended=1');
  }

  async loadProfile(): Promise<Profile> {
    const p = await firstValueFrom(this.api.me());
    this.profile.set(p);
    return p;
  }

  homeFor(role: Role | null): string {
    return role === 'sales' || role === 'manager' || role === 'admin' ? '/sales/dashboard' : '/candidate/overview';
  }

  private clearLocal() {
    this.token = null;
    this.demoEmail = null;
    writeStorage(DEMO_KEY, null);
    this.profile.set(null);
  }
}

/** Adds the bearer token (or demo header) to every API call. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(environment.apiUrl)) return next(req);
  const auth = inject(AuthService);
  const { token, demoEmail } = auth.credentials();
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : demoEmail ? { 'X-Demo-Email': demoEmail } : {};
  return next(req.clone({ setHeaders: headers })).pipe(catchError((e: unknown) => {
    if (e instanceof HttpErrorResponse && e.status === 401) auth.expired();
    return throwError(() => e);
  }));
};

/** Route guard: signed in, and (optionally) one of the given roles. Admins can open everything. */
export const roleGuard = (...roles: Role[]): CanActivateFn => () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const role = auth.role();
  if (!role) return router.parseUrl('/login');
  // Admins and managers have the Sales area; the Team page is for managers and admins; the candidate area is for candidates only.
  const staff = (role === 'admin' || role === 'manager') && roles.includes('sales');
  if (roles.length && !roles.includes(role) && !staff && !(role === 'admin' && roles.includes('manager'))) return router.parseUrl(auth.homeFor(role));
  return true;
};

export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.isSignedIn() ? inject(Router).parseUrl(auth.homeFor(auth.role())) : true;
};

/**
 * Session storage for Supabase that honours "Keep me signed in":
 * remembered sessions go to localStorage, others to sessionStorage (cleared when the tab closes).
 */
const REMEMBER_KEY = 'tp.remember';
const sessionStore = {
  getItem: (key: string) => {
    try { return localStorage.getItem(key) ?? sessionStorage.getItem(key); } catch { return null; }
  },
  setItem: (key: string, value: string) => {
    try {
      const remember = localStorage.getItem(REMEMBER_KEY) !== '0';
      (remember ? localStorage : sessionStorage).setItem(key, value);
      (remember ? sessionStorage : localStorage).removeItem(key);
    } catch { /* storage blocked */ }
  },
  removeItem: (key: string) => {
    try { localStorage.removeItem(key); sessionStorage.removeItem(key); } catch { /* storage blocked */ }
  },
};

function readStorage(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writeStorage(key: string, value: string | null) {
  try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch { /* storage blocked */ }
}

/** Plain-language text for the sign-in and sign-up errors Supabase returns. */
function authMessage(error: { message: string; code?: string; status?: number }): string {
  switch (error.code) {
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Too many sign-up emails were sent just now. Wait a few minutes and try again, or ask an admin to create your account.';
    case 'email_address_invalid':
      return 'That email address is not accepted. Use your real work email.';
    case 'invalid_credentials':
      return 'Email or password is not right. If you have not created an account yet, use Create account first.';
    case 'email_not_confirmed':
      return 'Confirm your email first: open the link we sent you, then sign in.';
    case 'user_already_exists':
      return 'An account with this email already exists. Sign in instead.';
    default:
      return error.status === 429 ? 'Too many tries. Wait a few minutes and try again.' : error.message;
  }
}
