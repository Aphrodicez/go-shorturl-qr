import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { LinkApi } from '../../core/link-api';
import { LinkHistory } from '../../core/link-history';
import { ApiError } from '../../core/link.model';
import { copyText, shortLink } from '../../core/short-link';

type CopyState = 'idle' | 'copied' | 'failed';

@Component({
  imports: [RouterLink],
  selector: 'app-home',
  styleUrl: './home.scss',
  templateUrl: './home.html',
})
export class Home {
  private readonly api = inject(LinkApi);
  protected readonly history = inject(LinkHistory);

  protected readonly url = signal('');
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly result = signal<{ code: string; shortUrl: string } | null>(null);
  protected readonly copyState = signal<CopyState>('idle');

  protected submit(event?: Event): void {
    event?.preventDefault();
    const url = this.url().trim();
    if (!url || this.pending()) {
      return;
    }
    this.pending.set(true);
    this.error.set(null);
    this.result.set(null);
    this.copyState.set('idle');
    this.api
      .create(url)
      .pipe(finalize(() => this.pending.set(false)))
      .subscribe({
        next: (link) => {
          this.history.add(link.shortCode);
          this.result.set({ code: link.shortCode, shortUrl: shortLink(link.shortCode) });
          this.url.set('');
        },
        error: (err: unknown) => {
          this.error.set(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
        },
      });
  }

  protected async copy(): Promise<void> {
    const result = this.result();
    if (!result) {
      return;
    }
    this.copyState.set((await copyText(result.shortUrl)) ? 'copied' : 'failed');
  }
}
