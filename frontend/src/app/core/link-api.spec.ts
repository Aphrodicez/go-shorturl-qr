import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { LinkApi } from './link-api';
import { ApiError, Link, LinkStats } from './link.model';

const link: Link = {
  id: 1,
  url: 'https://example.com',
  shortCode: 'abc1234',
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

describe('LinkApi', () => {
  let api: LinkApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(LinkApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('create posts the url', async () => {
    const result = firstValueFrom(api.create('https://example.com'));

    const req = http.expectOne('/api/shorten');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ url: 'https://example.com' });
    req.flush(link, { status: 201, statusText: 'Created' });

    expect(await result).toEqual(link);
  });

  it('get / stats / update / remove use the right method and path', async () => {
    const got = firstValueFrom(api.get('abc1234'));
    const getReq = http.expectOne('/api/shorten/abc1234');
    expect(getReq.request.method).toBe('GET');
    getReq.flush(link);
    expect(await got).toEqual(link);

    const statsBody: LinkStats = { ...link, accessCount: 3 };
    const stats = firstValueFrom(api.stats('abc1234'));
    const statsReq = http.expectOne('/api/shorten/abc1234/stats');
    expect(statsReq.request.method).toBe('GET');
    statsReq.flush(statsBody);
    expect(await stats).toEqual(statsBody);

    const updated = firstValueFrom(api.update('abc1234', 'https://new.example.com'));
    const putReq = http.expectOne('/api/shorten/abc1234');
    expect(putReq.request.method).toBe('PUT');
    expect(putReq.request.body).toEqual({ url: 'https://new.example.com' });
    putReq.flush({ ...link, url: 'https://new.example.com' });
    expect((await updated).url).toBe('https://new.example.com');

    const removed = firstValueFrom(api.remove('abc1234'), { defaultValue: undefined });
    const deleteReq = http.expectOne('/api/shorten/abc1234');
    expect(deleteReq.request.method).toBe('DELETE');
    deleteReq.flush(null, { status: 204, statusText: 'No Content' });
    expect(await removed).toBeUndefined();
  });

  it('encodes the code in the path', () => {
    api.get('a/b').subscribe();

    const req = http.expectOne(() => true);
    expect(req.request.url.endsWith('/shorten/a%2Fb')).toBe(true);
    req.flush(link);
  });

  it('maps a 400 body to ApiError', async () => {
    const result = firstValueFrom(api.create('nope'));

    http
      .expectOne('/api/shorten')
      .flush({ error: 'invalid url' }, { status: 400, statusText: 'Bad Request' });

    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(400);
    expect((error as ApiError).message).toBe('invalid url');
  });

  it('maps a 404 to ApiError', async () => {
    const result = firstValueFrom(api.stats('missing'));

    http
      .expectOne('/api/shorten/missing/stats')
      .flush({ error: 'not found' }, { status: 404, statusText: 'Not Found' });

    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(404);
  });

  it('maps a network error', async () => {
    const result = firstValueFrom(api.get('abc1234'));

    http.expectOne('/api/shorten/abc1234').error(new ProgressEvent('error'));

    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(0);
    expect((error as ApiError).message.length).toBeGreaterThan(0);
  });
});
