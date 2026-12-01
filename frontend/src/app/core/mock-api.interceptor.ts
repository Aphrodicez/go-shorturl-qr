import {
  HttpErrorResponse,
  HttpInterceptorFn,
  HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, mergeMap, of, throwError, timer } from 'rxjs';
import { environment } from '../../environments/environment';
import { Link, LinkStats } from './link.model';
import { isHttpUrl } from './safe-url';

const DELAY_MS = 100;
const CODE_LENGTH = 7;
const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const ROUTE = /^\/api\/shorten(?:\/([^/]+)(\/stats)?)?$/;

@Injectable({ providedIn: 'root' })
export class MockApiStore {
  private readonly links = new Map<string, LinkStats>();
  private nextId = 1;

  create(url: string): Link {
    const now = new Date().toISOString();
    const link: LinkStats = {
      id: this.nextId++,
      url,
      shortCode: this.newCode(),
      createdAt: now,
      updatedAt: now,
      accessCount: 0,
    };
    this.links.set(link.shortCode, link);
    return toLink(link);
  }

  access(code: string): Link | undefined {
    const link = this.links.get(code);
    if (!link) return undefined;
    link.accessCount++;
    return toLink(link);
  }

  stats(code: string): LinkStats | undefined {
    const link = this.links.get(code);
    return link && { ...link };
  }

  update(code: string, url: string): Link | undefined {
    const link = this.links.get(code);
    if (!link) return undefined;
    link.url = url;
    link.updatedAt = new Date().toISOString();
    return toLink(link);
  }

  remove(code: string): boolean {
    return this.links.delete(code);
  }

  private newCode(): string {
    let code: string;
    do {
      code = Array.from(
        { length: CODE_LENGTH },
        () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)],
      ).join('');
    } while (this.links.has(code));
    return code;
  }
}

export const mockApiInterceptor: HttpInterceptorFn = (req, next) => {
  if (!environment.useMockApi || !isMockRoute(req.url)) {
    return next(req);
  }
  const store = inject(MockApiStore);
  return timer(DELAY_MS).pipe(mergeMap(() => handle(store, req)));
};

function isMockRoute(url: string): boolean {
  return url === '/api/shorten' || url.startsWith('/api/shorten/');
}

function handle(store: MockApiStore, req: HttpRequest<unknown>): Observable<HttpResponse<unknown>> {
  const match = ROUTE.exec(req.url);
  const code = match?.[1] === undefined ? undefined : decodeURIComponent(match[1]);
  const isStats = match?.[2] !== undefined;

  if (match && code === undefined && req.method === 'POST') {
    const url = bodyUrl(req);
    return url === undefined ? invalidUrl(req) : ok(req, 201, store.create(url));
  }
  if (code !== undefined && isStats && req.method === 'GET') {
    return orNotFound(req, store.stats(code));
  }
  if (code !== undefined && !isStats) {
    switch (req.method) {
      case 'GET':
        return orNotFound(req, store.access(code));
      case 'PUT': {
        const url = bodyUrl(req);
        return url === undefined ? invalidUrl(req) : orNotFound(req, store.update(code, url));
      }
      case 'DELETE':
        return store.remove(code) ? ok(req, 204, null) : notFound(req);
    }
  }
  return notFound(req);
}

function bodyUrl(req: HttpRequest<unknown>): string | undefined {
  const url = (req.body as { url?: unknown } | null)?.url;
  return typeof url === 'string' && isHttpUrl(url) ? url : undefined;
}

function toLink({ accessCount: _, ...link }: LinkStats): Link {
  return link;
}

function ok(req: HttpRequest<unknown>, status: number, body: unknown) {
  return of(new HttpResponse({ status, body, url: req.url }));
}

function orNotFound(req: HttpRequest<unknown>, body: Link | undefined) {
  return body === undefined ? notFound(req) : ok(req, 200, body);
}

function fail(req: HttpRequest<unknown>, status: number, statusText: string, error: string) {
  return throwError(
    () => new HttpErrorResponse({ status, statusText, error: { error }, url: req.url }),
  );
}

function invalidUrl(req: HttpRequest<unknown>) {
  return fail(req, 400, 'Bad Request', 'url must be a valid http or https URL');
}

function notFound(req: HttpRequest<unknown>) {
  return fail(req, 404, 'Not Found', 'short link not found');
}
