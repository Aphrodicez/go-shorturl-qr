import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER } from 'rxjs';
import { routes } from './app.routes';
import { LinkApi } from './core/link-api';
import { Home } from './pages/home/home';
import { LinkDetail } from './pages/link-detail/link-detail';
import { NotFound } from './pages/not-found/not-found';
import { NAVIGATE, Redirect } from './pages/redirect/redirect';

describe('routes', () => {
  let api: Record<'create' | 'get' | 'update' | 'remove' | 'stats', ReturnType<typeof vi.fn>>;
  let navigate: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    api = {
      create: vi.fn(() => NEVER),
      get: vi.fn(() => NEVER),
      update: vi.fn(() => NEVER),
      remove: vi.fn(() => NEVER),
      stats: vi.fn(() => NEVER),
    };
    navigate = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: LinkApi, useValue: api },
        { provide: NAVIGATE, useValue: navigate },
      ],
    });
  });

  afterEach(() => localStorage.clear());

  async function resolve(url: string): Promise<unknown> {
    const harness = await RouterTestingHarness.create();
    return harness.navigateByUrl(url);
  }

  it('/ resolves to Home', async () => {
    expect(await resolve('/')).toBeInstanceOf(Home);
  });

  it('/links/abc resolves to LinkDetail', async () => {
    expect(await resolve('/links/abc')).toBeInstanceOf(LinkDetail);
    expect(api.stats).toHaveBeenCalledWith('abc');
    expect(api.get).not.toHaveBeenCalled();
  });

  it('/abc1234 resolves to Redirect', async () => {
    expect(await resolve('/abc1234')).toBeInstanceOf(Redirect);
    expect(api.get).toHaveBeenCalledWith('abc1234');
  });

  it('/a/b/c resolves to NotFound', async () => {
    expect(await resolve('/a/b/c')).toBeInstanceOf(NotFound);
    expect(api.get).not.toHaveBeenCalled();
  });

  it('/%25 resolves to Redirect with the decoded code %', async () => {
    expect(await resolve('/%25')).toBeInstanceOf(Redirect);
    expect(api.get).toHaveBeenCalledExactlyOnceWith('%');
  });

  it('the not found page links home', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/a/b/c');
    const el = harness.routeNativeElement as HTMLElement;
    expect(el.textContent).toContain('Page not found');
    expect(el.querySelector('a[href="/"]')).not.toBeNull();
  });
});
