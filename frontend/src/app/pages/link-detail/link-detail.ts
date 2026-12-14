import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, finalize } from 'rxjs';
import { LinkApi } from '../../core/link-api';
import { LinkHistory } from '../../core/link-history';
import { ApiError, LinkStats } from '../../core/link.model';
import { copyText, shortLink } from '../../core/short-link';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'loaded'; link: LinkStats }
  | { kind: 'not-found' }
  | { kind: 'error'; message: string; canRetry: boolean };

type CopyState = 'idle' | 'copied' | 'failed';

const GENERIC_ERROR = 'Something went wrong. Please try again.';

function messageOf(err: unknown): string {
  return err instanceof ApiError ? err.message : GENERIC_ERROR;
}

@Component({
  imports: [DatePipe, RouterLink],
  selector: 'app-link-detail',
  styleUrl: './link-detail.scss',
  templateUrl: './link-detail.html',
})
export class LinkDetail {
  private readonly api = inject(LinkApi);
  private readonly history = inject(LinkHistory);
  private readonly router = inject(Router);

  protected readonly code = signal('');
  protected readonly state = signal<LoadState>({ kind: 'loading' });
  protected readonly copyState = signal<CopyState>('idle');
  // The mock API and an API without PUBLIC_BASE_URL have no QR image; hide it then.
  protected readonly qrFailed = signal(false);

  protected readonly editing = signal(false);
  protected readonly draftUrl = signal('');
  protected readonly saving = signal(false);
  protected readonly editError = signal<string | null>(null);

  protected readonly confirmingDelete = signal(false);
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);

  private loadSub?: Subscription;

  constructor() {
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => this.loadSub?.unsubscribe());
    inject(ActivatedRoute)
      .paramMap.pipe(takeUntilDestroyed())
      .subscribe((params) => {
        this.code.set(params.get('code') ?? '');
        this.resetActions();
        this.load();
      });
  }

  protected shortUrl(): string {
    return shortLink(this.code());
  }

  protected qrSrc(): string {
    return `/api/shorten/${encodeURIComponent(this.code())}/qr`;
  }

  protected load(): void {
    this.loadSub?.unsubscribe();
    this.state.set({ kind: 'loading' });
    this.loadSub = this.api.stats(this.code()).subscribe({
      next: (link) => this.state.set({ kind: 'loaded', link }),
      error: (err: unknown) => {
        if (err instanceof ApiError && err.status === 404) {
          this.state.set({ kind: 'not-found' });
        } else {
          this.state.set({
            kind: 'error',
            message: messageOf(err),
            canRetry: err instanceof ApiError && (err.status === 0 || err.status >= 500),
          });
        }
      },
    });
  }

  protected async copy(): Promise<void> {
    this.copyState.set((await copyText(this.shortUrl())) ? 'copied' : 'failed');
  }

  protected startEdit(link: LinkStats): void {
    this.draftUrl.set(link.url);
    this.editError.set(null);
    this.editing.set(true);
  }

  protected cancelEdit(): void {
    this.editing.set(false);
    this.editError.set(null);
  }

  protected save(event?: Event): void {
    event?.preventDefault();
    const url = this.draftUrl().trim();
    if (this.saving()) {
      return;
    }
    this.saving.set(true);
    this.editError.set(null);
    this.api
      .update(this.code(), url)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: (link) => {
          const current = this.state();
          if (current.kind === 'loaded') {
            this.state.set({ kind: 'loaded', link: { ...current.link, ...link } });
          }
          this.editing.set(false);
        },
        error: (err: unknown) => this.editError.set(messageOf(err)),
      });
  }

  protected askDelete(): void {
    this.deleteError.set(null);
    this.confirmingDelete.set(true);
  }

  protected cancelDelete(): void {
    this.confirmingDelete.set(false);
  }

  protected confirmDelete(): void {
    if (this.deleting()) {
      return;
    }
    const code = this.code();
    this.deleting.set(true);
    this.deleteError.set(null);
    this.api
      .remove(code)
      .pipe(finalize(() => this.deleting.set(false)))
      .subscribe({
        next: () => this.forgetAndLeave(code),
        error: (err: unknown) => {
          if (err instanceof ApiError && err.status === 404) {
            this.forgetAndLeave(code);
          } else {
            this.deleteError.set(messageOf(err));
          }
        },
      });
  }

  private forgetAndLeave(code: string): void {
    this.history.remove(code);
    void this.router.navigateByUrl('/');
  }

  private resetActions(): void {
    this.copyState.set('idle');
    this.qrFailed.set(false);
    this.editing.set(false);
    this.editError.set(null);
    this.confirmingDelete.set(false);
    this.deleteError.set(null);
  }
}
