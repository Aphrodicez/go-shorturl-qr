import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable, firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { LinkApi } from './link-api';
import { ApiError } from './link.model';
import { mockApiInterceptor } from './mock-api.interceptor';

describe('mockApiInterceptor', () => {
  const original = environment.useMockApi;
  let api: LinkApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([mockApiInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    api = TestBed.inject(LinkApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    environment.useMockApi = original;
    http.verify();
  });

  describe('when enabled', () => {
    beforeEach(() => {
      environment.useMockApi = true;
    });

    it('create returns 201 with all five fields', async () => {
      const link = await firstValueFrom(api.create('https://example.com'));

      expect(link.id).toBe(1);
      expect(link.url).toBe('https://example.com');
      expect(link.shortCode).toMatch(/^[0-9A-Za-z]{7}$/);
      expect(new Date(link.createdAt).toISOString()).toBe(link.createdAt);
      expect(link.updatedAt).toBe(link.createdAt);
      expect(Object.keys(link).sort()).toEqual(
        ['createdAt', 'id', 'shortCode', 'updatedAt', 'url'].sort(),
      );

      const second = await firstValueFrom(api.create('https://example.org'));
      expect(second.id).toBe(2);
      expect(second.shortCode).not.toBe(link.shortCode);
    });

    it('create with an invalid url returns 400 with an error message', async () => {
      const error = await firstValueFrom(api.create('example.com')).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(400);
      expect((error as ApiError).message.length).toBeGreaterThan(0);
    });

    it('get counts accesses and stats does not', async () => {
      const { shortCode } = await firstValueFrom(api.create('https://example.com'));

      const got = await firstValueFrom(api.get(shortCode));
      expect(got.url).toBe('https://example.com');
      expect('accessCount' in got).toBe(false);
      await firstValueFrom(api.get(shortCode));

      expect((await firstValueFrom(api.stats(shortCode))).accessCount).toBe(2);
      expect((await firstValueFrom(api.stats(shortCode))).accessCount).toBe(2);
    });

    it('update changes url and updatedAt only', async () => {
      const created = await firstValueFrom(api.create('https://example.com'));
      await new Promise((resolve) => setTimeout(resolve, 5));

      const updated = await firstValueFrom(
        api.update(created.shortCode, 'https://new.example.com'),
      );

      expect(updated.url).toBe('https://new.example.com');
      expect(updated.updatedAt).not.toBe(created.updatedAt);
      expect({ ...updated, url: created.url, updatedAt: created.updatedAt }).toEqual(created);
    });

    it('update with an invalid url returns 400', async () => {
      const { shortCode } = await firstValueFrom(api.create('https://example.com'));

      const error = await firstValueFrom(api.update(shortCode, 'javascript:alert(1)')).catch(
        (e: unknown) => e,
      );

      expect((error as ApiError).status).toBe(400);
    });

    it('delete returns 204, then get returns 404', async () => {
      const { shortCode } = await firstValueFrom(api.create('https://example.com'));

      await expect(
        firstValueFrom(api.remove(shortCode), { defaultValue: undefined }),
      ).resolves.toBeUndefined();

      const error = await firstValueFrom(api.get(shortCode)).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(404);
      expect((error as ApiError).message.length).toBeGreaterThan(0);
    });

    it('unknown codes return 404 for every endpoint', async () => {
      const calls: Observable<unknown>[] = [
        api.get('missing'),
        api.stats('missing'),
        api.update('missing', 'https://example.com'),
        api.remove('missing'),
      ];
      for (const call of calls) {
        const error = await firstValueFrom(call).catch((e: unknown) => e);
        expect((error as ApiError).status).toBe(404);
      }
    });

    it('decodes the code from the path', async () => {
      const error = await firstValueFrom(api.get('a/b')).catch((e: unknown) => e);

      expect((error as ApiError).status).toBe(404);
    });

    it('passes through requests outside /api/shorten', () => {
      TestBed.inject(HttpClient).get('/other').subscribe();

      http.expectOne('/other').flush({});
    });
  });

  it('passes every request through when disabled', () => {
    environment.useMockApi = false;

    api.create('https://example.com').subscribe();

    http.expectOne('/api/shorten').flush({});
  });
});
