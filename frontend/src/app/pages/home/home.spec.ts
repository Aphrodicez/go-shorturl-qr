import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { LinkApi } from '../../core/link-api';
import { LinkHistory } from '../../core/link-history';
import { ApiError, Link } from '../../core/link.model';
import { Home } from './home';

function link(shortCode: string, url = 'https://example.com'): Link {
  return { id: 1, url, shortCode, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
}

describe('Home', () => {
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  let api: { create: ReturnType<typeof vi.fn> };
  let fixture: ComponentFixture<Home>;
  let el: HTMLElement;

  function stubClipboard(value: unknown): void {
    Object.defineProperty(navigator, 'clipboard', { value, configurable: true });
  }

  async function setup(): Promise<void> {
    fixture = TestBed.createComponent(Home);
    el = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  }

  function typeUrl(value: string): void {
    const input = el.querySelector('input') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  function submit(): void {
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  }

  function button(text: string): HTMLButtonElement {
    const found = Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim() === text);
    if (!found) throw new Error(`button "${text}" not found`);
    return found;
  }

  function status(): string {
    return Array.from(el.querySelectorAll('[role="status"], [role="alert"]'))
      .map((n) => n.textContent ?? '')
      .join(' ');
  }

  beforeEach(() => {
    localStorage.clear();
    api = { create: vi.fn() };
    TestBed.configureTestingModule({
      imports: [Home],
      providers: [provideRouter([]), { provide: LinkApi, useValue: api }],
    });
  });

  afterEach(() => {
    if (originalClipboard) {
      Object.defineProperty(navigator, 'clipboard', originalClipboard);
    } else {
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
    localStorage.clear();
  });

  async function shortenAbc(): Promise<void> {
    api.create.mockReturnValue(of(link('abc1234')));
    await setup();
    typeUrl('  https://example.com  ');
    submit();
    await fixture.whenStable();
  }

  it('submits and shows the short link', async () => {
    await shortenAbc();
    expect(api.create).toHaveBeenCalledWith('https://example.com');
    expect(el.textContent).toContain(`${window.location.origin}/abc1234`);
    expect(el.querySelector('.result a[href="/links/abc1234"]')).not.toBeNull();
    expect(TestBed.inject(LinkHistory).codes()).toContain('abc1234');
  });

  it('shows the API error', async () => {
    api.create.mockReturnValue(throwError(() => new ApiError(400, 'invalid url')));
    await setup();
    typeUrl('nope');
    submit();
    await fixture.whenStable();
    expect(el.querySelector('form')!.parentElement!.textContent).toContain('invalid url');
    expect(status()).toContain('invalid url');
    expect(el.querySelector('.result')).toBeNull();
  });

  it('clears the previous result on a new submit', async () => {
    await shortenAbc();
    api.create.mockReturnValue(throwError(() => new ApiError(0, 'Could not reach the server.')));
    typeUrl('https://other.example');
    submit();
    await fixture.whenStable();
    expect(el.querySelector('.result')).toBeNull();
    expect(status()).toContain('Could not reach the server.');
  });

  it('does not submit an empty input', async () => {
    await setup();
    typeUrl('   ');
    submit();
    await fixture.whenStable();
    expect(api.create).not.toHaveBeenCalled();
  });

  it('sends one request on double click', async () => {
    const pending = new Subject<Link>();
    api.create.mockReturnValue(pending);
    await setup();
    typeUrl('https://example.com');
    submit();
    submit();
    await fixture.whenStable();
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);

    pending.next(link('abc1234'));
    pending.complete();
    await fixture.whenStable();
    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
  });

  it('copy writes the short link', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard({ writeText });
    await shortenAbc();
    button('Copy').click();
    await fixture.whenStable();
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/abc1234`);
    expect(status()).toContain('Copied');
  });

  it('copy failure is handled when writeText rejects', async () => {
    stubClipboard({ writeText: vi.fn().mockRejectedValue(new Error('denied')) });
    await shortenAbc();
    button('Copy').click();
    await fixture.whenStable();
    expect(status()).toContain('Copy failed');
  });

  it('copy failure is handled when the clipboard is unavailable', async () => {
    stubClipboard(undefined);
    await shortenAbc();
    button('Copy').click();
    await fixture.whenStable();
    expect(status()).toContain('Copy failed');
  });

  it('lists history', async () => {
    const history = TestBed.inject(LinkHistory);
    history.add('first');
    history.add('second');
    await setup();
    const hrefs = Array.from(el.querySelectorAll<HTMLAnchorElement>('.history a')).map((a) =>
      a.getAttribute('href'),
    );
    expect(hrefs).toEqual(['/links/second', '/links/first']);
  });

  it('shows an empty state without history', async () => {
    await setup();
    expect(el.querySelector('.history a')).toBeNull();
    expect(el.textContent).toContain('No links yet');
  });
});
