import { Component, DestroyRef, InjectionToken, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { LinkApi } from '../../core/link-api';
import { ApiError } from '../../core/link.model';
import { isHttpUrl } from '../../core/safe-url';

export const NAVIGATE = new InjectionToken<(url: string) => void>('NAVIGATE', {
  providedIn: 'root',
  factory: () => (url: string) => window.location.replace(url),
});

type RedirectState =
  | { kind: 'loading' }
  | { kind: 'unsafe'; url: string }
  | { kind: 'not-found' }
  | { kind: 'error'; message: string; canRetry: boolean };

const GENERIC_ERROR = 'Something went wrong. Please try again.';

@Component({
  imports: [RouterLink],
  selector: 'app-redirect',
  styleUrl: './redirect.scss',
  templateUrl: './redirect.html',
})
export class Redirect {
  private readonly api = inject(LinkApi);
  private readonly navigate = inject(NAVIGATE);

  protected readonly code = signal('');
  protected readonly state = signal<RedirectState>({ kind: 'loading' });

  private loadSub?: Subscription;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.loadSub?.unsubscribe());
    inject(ActivatedRoute)
      .paramMap.pipe(takeUntilDestroyed())
      .subscribe((params) => {
        this.code.set(params.get('code') ?? '');
        this.load();
      });
  }

  protected load(): void {
    this.loadSub?.unsubscribe();
    this.state.set({ kind: 'loading' });
    this.loadSub = this.api.get(this.code()).subscribe({
      next: (link) => {
        if (isHttpUrl(link.url)) {
          this.navigate(link.url);
        } else {
          this.state.set({ kind: 'unsafe', url: link.url });
        }
      },
      error: (err: unknown) => {
        if (err instanceof ApiError && err.status === 404) {
          this.state.set({ kind: 'not-found' });
        } else {
          this.state.set({
            kind: 'error',
            message: err instanceof ApiError ? err.message : GENERIC_ERROR,
            canRetry: err instanceof ApiError && (err.status === 0 || err.status >= 500),
          });
        }
      },
    });
  }
}
