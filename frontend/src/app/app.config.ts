import { APP_INITIALIZER, ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import { routes } from './app.routes';
import { AuthService, authInterceptor } from './core/auth.service';
import { detectDataSource, localDataInterceptor } from './core/local/data-source';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes, withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'top' })),
    provideHttpClient(withInterceptors([authInterceptor, localDataInterceptor])),
    // Pick the API or local data, then restore the session, before the first route guard runs.
    { provide: APP_INITIALIZER, multi: true, useFactory: (auth: AuthService) => async () => { await detectDataSource(); await auth.init(); }, deps: [AuthService] },
  ],
};
