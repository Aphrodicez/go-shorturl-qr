import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';
import { ApiError, Link, LinkStats } from './link.model';

const BASE = '/api/shorten';
const NETWORK_ERROR = 'Could not reach the server. Please try again.';
const GENERIC_ERROR = 'Something went wrong. Please try again.';

@Injectable({ providedIn: 'root' })
export class LinkApi {
  private readonly http = inject(HttpClient);

  create(url: string): Observable<Link> {
    return this.http.post<Link>(BASE, { url }).pipe(catchError(toApiError));
  }

  get(code: string): Observable<Link> {
    return this.http.get<Link>(path(code)).pipe(catchError(toApiError));
  }

  update(code: string, url: string): Observable<Link> {
    return this.http.put<Link>(path(code), { url }).pipe(catchError(toApiError));
  }

  remove(code: string): Observable<void> {
    return this.http.delete(path(code)).pipe(
      map(() => undefined),
      catchError(toApiError),
    );
  }

  stats(code: string): Observable<LinkStats> {
    return this.http.get<LinkStats>(`${path(code)}/stats`).pipe(catchError(toApiError));
  }
}

function path(code: string): string {
  return `${BASE}/${encodeURIComponent(code)}`;
}

function toApiError(err: HttpErrorResponse): Observable<never> {
  if (err.status === 0) {
    return throwError(() => new ApiError(0, NETWORK_ERROR));
  }
  const message = typeof err.error?.error === 'string' ? err.error.error : GENERIC_ERROR;
  return throwError(() => new ApiError(err.status, message));
}
