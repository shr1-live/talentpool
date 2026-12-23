import { APP_INITIALIZER, ApplicationConfig, ErrorHandler, provideZoneChangeDetection } from '@angular/core';
import { ErrorReporter } from './core/error-reporter';
import { provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import { routes } from './app.routes';
import { AuthService, authInterceptor } from './core/auth.service';
import { detectDataSource, localDataInterceptor } from './core/local/data-source';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    { provide: ErrorHandler, useClass: ErrorReporter },
    provideRouter(routes, withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'top' })),
    provideHttpClient(withXhr(), withInterceptors([authInterceptor, localDataInterceptor])),
    // Pick the API or local data, then restore the session, before the first route guard runs.
    { provide: APP_INITIALIZER, multi: true, useFactory: (auth: AuthService) => async () => { await detectDataSource(); await auth.init(); }, deps: [AuthService] },
  ],
};
