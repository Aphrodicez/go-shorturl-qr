import { Injectable, Signal, signal } from '@angular/core';

const STORAGE_KEY = 'go-shorturl-qr.codes';
const MAX_CODES = 50;

@Injectable({ providedIn: 'root' })
export class LinkHistory {
  private readonly state = signal<string[]>(load());
  readonly codes: Signal<string[]> = this.state.asReadonly();

  add(code: string): void {
    this.update([code, ...this.state().filter((c) => c !== code)].slice(0, MAX_CODES));
  }

  remove(code: string): void {
    this.update(this.state().filter((c) => c !== code));
  }

  private update(codes: string[]): void {
    this.state.set(codes);
    save(codes);
  }
}

function load(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) && parsed.every((c) => typeof c === 'string') ? parsed : [];
  } catch {
    return [];
  }
}

function save(codes: string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(codes));
  } catch {
    // Storage unavailable or full: keep the in-memory list.
  }
}
