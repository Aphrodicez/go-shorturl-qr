import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject, of, throwError } from 'rxjs';
import { LinkApi } from '../../core/link-api';
import { LinkHistory } from '../../core/link-history';
import { ApiError, Link, LinkStats } from '../../core/link.model';
import { LinkDetail } from './link-detail';

@Component({ template: '<p class="home-stub">home</p>' })
class HomeStub {}

const CREATED = '2026-11-02T10:15:00Z';
const UPDATED = '2026-11-20T08:30:00Z';

function stats(overrides: Partial<LinkStats> = {}): LinkStats {
  return {
    id: 1,
    url: 'https://example.com/original',
    shortCode: 'abc1234',
    createdAt: CREATED,
    updatedAt: UPDATED,
    accessCount: 42,
    ...overrides,
  };
}

function updated(url: string): Link {
  return { id: 1, url, shortCode: 'abc1234', createdAt: CREATED, updatedAt: '2026-12-01T12:00:00Z' };
}

function localDate(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(new Date(iso));
}

describe('LinkDetail', () => {
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  let api: {
    stats: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
    get: ReturnType<typeof vi.fn>;
  };
  let harness: RouterTestingHarness;

  function el(): HTMLElement {
    return harness.routeNativeElement as HTMLElement;
  }

  async function open(code = 'abc1234'): Promise<void> {
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/links/${code}`);
    await harness.fixture.whenStable();
  }

  async function settle(): Promise<void> {
    await harness.fixture.whenStable();
  }

  function button(text: string): HTMLButtonElement {
    const found = Array.from(el().querySelectorAll('button')).find((b) => b.textContent?.trim() === text);
    if (!found) throw new Error(`button "${text}" not found`);
    return found;
  }

  function hasButton(text: string): boolean {
    return Array.from(el().querySelectorAll('button')).some((b) => b.textContent?.trim() === text);
  }

  function alerts(): string {
    return Array.from(el().querySelectorAll('[role="alert"]'))
      .map((n) => n.textContent ?? '')
      .join(' ');
  }

  function typeUrl(value: string): void {
    const input = el().querySelector('form input') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  function submitEdit(): void {
    el().querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  }

  beforeEach(() => {
    localStorage.clear();
    api = { stats: vi.fn(), update: vi.fn(), remove: vi.fn(), get: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'links/:code', component: LinkDetail },
          { path: '', component: HomeStub },
        ]),
        { provide: LinkApi, useValue: api },
      ],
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

  it('loads with stats and never calls get', async () => {
    api.stats.mockReturnValue(of(stats()));
    await open();
    expect(api.stats).toHaveBeenCalledWith('abc1234');
    expect(api.get).not.toHaveBeenCalled();
  });

  it('shows a loading state until stats arrive', async () => {
    const pending = new Subject<LinkStats>();
    api.stats.mockReturnValue(pending);
    await open();
    expect(el().textContent).toContain('Loading');
    pending.next(stats());
    pending.complete();
    await settle();
    expect(el().textContent).not.toContain('Loading');
    expect(el().textContent).toContain('https://example.com/original');
  });

  it('renders url, short link, access count and local dates', async () => {
    api.stats.mockReturnValue(of(stats()));
    await open();
    const text = el().textContent ?? '';
    expect(text).toContain('https://example.com/original');
    expect(text).toContain(`${window.location.origin}/abc1234`);
    expect(el().querySelector('.access-count')!.textContent).toContain('42');
    expect(el().querySelector('.created')!.textContent).toContain(localDate(CREATED));
    expect(el().querySelector('.updated')!.textContent).toContain(localDate(UPDATED));
  });

  it('shows the QR code for the short link', async () => {
    api.stats.mockReturnValue(of(stats()));
    await open();
    const img = el().querySelector<HTMLImageElement>('img.qr');
    expect(img).not.toBeNull();
    expect(img!.getAttribute('src')).toBe('/api/shorten/abc1234/qr');
    expect(img!.alt).toContain('abc1234');
  });

  it('hides the QR code when the image fails to load', async () => {
    api.stats.mockReturnValue(of(stats()));
    await open();
    el().querySelector('img.qr')!.dispatchEvent(new Event('error'));
    await settle();
    expect(el().querySelector('img.qr')).toBeNull();
  });

  it('reloads when the code param changes', async () => {
    api.stats.mockImplementation((code: string) => of(stats({ shortCode: code, url: `https://example.com/${code}` })));
    await open('first');
    await harness.navigateByUrl('/links/second');
    await settle();
    expect(api.stats).toHaveBeenLastCalledWith('second');
    expect(el().textContent).toContain('https://example.com/second');
  });

  it('shows a not found state with a link home on 404', async () => {
    api.stats.mockReturnValue(throwError(() => new ApiError(404, 'short code not found')));
    await open();
    expect(el().textContent).toContain('Link not found');
    expect(el().querySelector('a[href="/"]')).not.toBeNull();
    expect(hasButton('Edit')).toBe(false);
  });

  it('shows the message and a retry on network failure', async () => {
    api.stats.mockReturnValueOnce(throwError(() => new ApiError(0, 'Could not reach the server. Please try again.')));
    await open();
    expect(alerts()).toContain('Could not reach the server. Please try again.');

    api.stats.mockReturnValueOnce(of(stats()));
    button('Retry').click();
    await settle();
    expect(api.stats).toHaveBeenCalledTimes(2);
    expect(el().textContent).toContain('https://example.com/original');
    expect(hasButton('Retry')).toBe(false);
  });

  it('offers a retry when a proxy reports the API down (502)', async () => {
    api.stats.mockReturnValueOnce(throwError(() => new ApiError(502, 'Something went wrong. Please try again.')));
    await open();
    expect(alerts()).toContain('Something went wrong. Please try again.');

    api.stats.mockReturnValueOnce(of(stats()));
    button('Retry').click();
    await settle();
    expect(api.stats).toHaveBeenCalledTimes(2);
    expect(el().textContent).toContain('https://example.com/original');
  });

  it('shows the message without retry for client errors', async () => {
    api.stats.mockReturnValue(throwError(() => new ApiError(400, 'invalid short code')));
    await open();
    expect(alerts()).toContain('invalid short code');
    expect(hasButton('Retry')).toBe(false);
  });

  it('edit is prefilled and save calls update and shows the new URL', async () => {
    api.stats.mockReturnValue(of(stats()));
    await open();
    button('Edit').click();
    await settle();
    expect((el().querySelector('form input') as HTMLInputElement).value).toBe('https://example.com/original');

    api.update.mockReturnValue(of(updated('https://example.com/new')));
    typeUrl('  https://example.com/new  ');
    submitEdit();
    await settle();
    expect(api.update).toHaveBeenCalledWith('abc1234', 'https://example.com/new');
    expect(el().querySelector('form')).toBeNull();
    expect(el().textContent).toContain('https://example.com/new');
    expect(el().querySelector('.updated')!.textContent).toContain(localDate('2026-12-01T12:00:00Z'));
    expect(api.get).not.toHaveBeenCalled();
  });

  it('update 400 shows the API message and keeps the form open', async () => {
    api.stats.mockReturnValue(of(stats()));
    api.update.mockReturnValue(throwError(() => new ApiError(400, 'invalid url')));
    await open();
    button('Edit').click();
    await settle();
    typeUrl('not a url');
    submitEdit();
    await settle();
    expect(alerts()).toContain('invalid url');
    expect(el().querySelector('form')).not.toBeNull();
    expect((el().querySelector('form input') as HTMLInputElement).value).toBe('not a url');
  });

  it('disables save while the update is pending', async () => {
    const pending = new Subject<Link>();
    api.stats.mockReturnValue(of(stats()));
    api.update.mockReturnValue(pending);
    await open();
    button('Edit').click();
    await settle();
    typeUrl('https://example.com/new');
    submitEdit();
    submitEdit();
    await settle();
    expect(api.update).toHaveBeenCalledTimes(1);
    expect(el().querySelector<HTMLButtonElement>('form button[type="submit"]')!.disabled).toBe(true);
    pending.next(updated('https://example.com/new'));
    pending.complete();
    await settle();
    expect(el().querySelector('form')).toBeNull();
  });

  it('cancel restores view mode without saving', async () => {
    api.stats.mockReturnValue(of(stats()));
    await open();
    button('Edit').click();
    await settle();
    typeUrl('https://example.com/changed');
    button('Cancel').click();
    await settle();
    expect(el().querySelector('form')).toBeNull();
    expect(api.update).not.toHaveBeenCalled();
    expect(el().textContent).toContain('https://example.com/original');
    expect(el().textContent).not.toContain('https://example.com/changed');
  });

  it('delete asks for confirmation, removes, forgets the code and navigates home', async () => {
    const history = TestBed.inject(LinkHistory);
    history.add('other');
    history.add('abc1234');
    api.stats.mockReturnValue(of(stats()));
    api.remove.mockReturnValue(of(undefined));
    await open();

    button('Delete').click();
    await settle();
    expect(api.remove).not.toHaveBeenCalled();

    button('Confirm delete').click();
    await settle();
    expect(api.remove).toHaveBeenCalledWith('abc1234');
    expect(history.codes()).toEqual(['other']);
    expect(TestBed.inject(Router).url).toBe('/');
    expect(el().querySelector('.home-stub')).not.toBeNull();
  });

  it('cancelling the delete confirmation keeps the link', async () => {
    api.stats.mockReturnValue(of(stats()));
    await open();
    button('Delete').click();
    await settle();
    button('Cancel').click();
    await settle();
    expect(api.remove).not.toHaveBeenCalled();
    expect(hasButton('Confirm delete')).toBe(false);
    expect(hasButton('Delete')).toBe(true);
  });

  it('a failed delete shows the message and stays', async () => {
    const history = TestBed.inject(LinkHistory);
    history.add('abc1234');
    api.stats.mockReturnValue(of(stats()));
    api.remove.mockReturnValue(throwError(() => new ApiError(0, 'Could not reach the server. Please try again.')));
    await open();
    button('Delete').click();
    await settle();
    button('Confirm delete').click();
    await settle();
    expect(alerts()).toContain('Could not reach the server. Please try again.');
    expect(TestBed.inject(Router).url).toBe('/links/abc1234');
    expect(history.codes()).toEqual(['abc1234']);
  });

  it('a 404 on delete treats the link as gone', async () => {
    const history = TestBed.inject(LinkHistory);
    history.add('abc1234');
    api.stats.mockReturnValue(of(stats()));
    api.remove.mockReturnValue(throwError(() => new ApiError(404, 'short code not found')));
    await open();
    button('Delete').click();
    await settle();
    button('Confirm delete').click();
    await settle();
    expect(history.codes()).toEqual([]);
    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('copy writes the short link', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    api.stats.mockReturnValue(of(stats()));
    await open();
    button('Copy').click();
    await settle();
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/abc1234`);
    expect(el().querySelector('[role="status"]')!.textContent).toContain('Copied');
  });

  it('copy failure is reported', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    api.stats.mockReturnValue(of(stats()));
    await open();
    button('Copy').click();
    await settle();
    expect(el().querySelector('[role="status"]')!.textContent).toContain('Copy failed');
  });
});
