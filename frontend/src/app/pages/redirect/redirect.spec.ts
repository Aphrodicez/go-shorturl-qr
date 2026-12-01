import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject, of, throwError } from 'rxjs';
import { LinkApi } from '../../core/link-api';
import { ApiError, Link } from '../../core/link.model';
import { NAVIGATE, Redirect } from './redirect';

@Component({ template: '<p class="home-stub">home</p>' })
class HomeStub {}

function link(url: string, shortCode = 'abc1234'): Link {
  return {
    id: 1,
    url,
    shortCode,
    createdAt: '2026-11-02T10:15:00Z',
    updatedAt: '2026-11-02T10:15:00Z',
  };
}

describe('Redirect', () => {
  let api: { get: ReturnType<typeof vi.fn>; stats: ReturnType<typeof vi.fn> };
  let navigate: ReturnType<typeof vi.fn>;
  let harness: RouterTestingHarness;

  function el(): HTMLElement {
    return harness.routeNativeElement as HTMLElement;
  }

  async function open(code = 'abc1234'): Promise<void> {
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/${code}`);
    await harness.fixture.whenStable();
  }

  function hasButton(text: string): boolean {
    return Array.from(el().querySelectorAll('button')).some((b) => b.textContent?.trim() === text);
  }

  function button(text: string): HTMLButtonElement {
    const found = Array.from(el().querySelectorAll('button')).find((b) => b.textContent?.trim() === text);
    if (!found) throw new Error(`button "${text}" not found`);
    return found;
  }

  beforeEach(() => {
    api = { get: vi.fn(), stats: vi.fn() };
    navigate = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: HomeStub },
          { path: ':code', component: Redirect },
        ]),
        { provide: LinkApi, useValue: api },
        { provide: NAVIGATE, useValue: navigate },
      ],
    });
  });

  it('redirects to the original url', async () => {
    api.get.mockReturnValue(of(link('https://example.com/original')));
    await open('abc1234');
    expect(api.get).toHaveBeenCalledWith('abc1234');
    expect(api.stats).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('https://example.com/original');
  });

  it('shows a redirecting message while loading', async () => {
    const pending = new Subject<Link>();
    api.get.mockReturnValue(pending);
    await open();
    expect(el().textContent).toContain('Redirecting');
    expect(navigate).not.toHaveBeenCalled();
    pending.next(link('http://example.com/plain'));
    pending.complete();
    await harness.fixture.whenStable();
    expect(navigate).toHaveBeenCalledExactlyOnceWith('http://example.com/plain');
  });

  it('does not follow unsafe urls', async () => {
    api.get.mockReturnValue(of(link('javascript:alert(1)')));
    await open();
    expect(navigate).not.toHaveBeenCalled();
    expect(el().textContent?.toLowerCase()).toContain('unsafe link');
    expect(el().textContent).toContain('javascript:alert(1)');
    const hrefs = Array.from(el().querySelectorAll('a')).map((a) => a.getAttribute('href') ?? '');
    expect(hrefs.some((h) => h.includes('javascript'))).toBe(false);
    expect(el().textContent).not.toContain('Redirecting');
  });

  it('404 shows not found', async () => {
    api.get.mockReturnValue(throwError(() => new ApiError(404, 'short code not found')));
    await open();
    expect(el().textContent).toContain('Link not found');
    expect(el().querySelector('a[href="/"]')).not.toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('a 200-character code reaches get intact and its 404 shows not found', async () => {
    const code = 'a1B2c3D4e5'.repeat(20);
    api.get.mockReturnValue(throwError(() => new ApiError(404, 'short code not found')));
    await open(code);
    expect(api.get).toHaveBeenCalledExactlyOnceWith(code);
    expect(el().textContent).toContain('Link not found');
  });

  it('network error offers retry', async () => {
    api.get.mockReturnValueOnce(throwError(() => new ApiError(0, 'Could not reach the server. Please try again.')));
    await open();
    expect(el().querySelector('[role="alert"]')!.textContent).toContain(
      'Could not reach the server. Please try again.',
    );
    expect(navigate).not.toHaveBeenCalled();

    api.get.mockReturnValueOnce(of(link('https://example.com/original')));
    button('Retry').click();
    await harness.fixture.whenStable();
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(navigate).toHaveBeenCalledExactlyOnceWith('https://example.com/original');
  });

  it('a proxy-reported outage (502) offers retry', async () => {
    api.get.mockReturnValueOnce(throwError(() => new ApiError(502, 'Something went wrong. Please try again.')));
    await open();
    expect(el().querySelector('[role="alert"]')!.textContent).toContain('Something went wrong. Please try again.');

    api.get.mockReturnValueOnce(of(link('https://example.com/original')));
    button('Retry').click();
    await harness.fixture.whenStable();
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(navigate).toHaveBeenCalledExactlyOnceWith('https://example.com/original');
  });

  it('client errors show the message without retry', async () => {
    api.get.mockReturnValue(throwError(() => new ApiError(400, 'invalid short code')));
    await open();
    expect(el().querySelector('[role="alert"]')!.textContent).toContain('invalid short code');
    expect(hasButton('Retry')).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });
});
