import { TestBed } from '@angular/core/testing';
import { LinkHistory } from './link-history';

const KEY = 'go-shorturl-qr.codes';

function freshInstance(): LinkHistory {
  return TestBed.runInInjectionContext(() => new LinkHistory());
}

describe('LinkHistory', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('starts empty', () => {
    expect(TestBed.inject(LinkHistory).codes()).toEqual([]);
  });

  it('adds newest first without duplicates', () => {
    const history = TestBed.inject(LinkHistory);
    history.add('a');
    history.add('b');
    history.add('a');
    expect(history.codes()).toEqual(['a', 'b']);
  });

  it('removes a code', () => {
    const history = TestBed.inject(LinkHistory);
    history.add('a');
    history.add('b');
    history.remove('a');
    expect(history.codes()).toEqual(['b']);
  });

  it('persists across instances', () => {
    const history = TestBed.inject(LinkHistory);
    history.add('a');
    history.add('b');
    history.remove('a');
    expect(freshInstance().codes()).toEqual(['b']);
  });

  it('treats corrupt storage as an empty list', () => {
    localStorage.setItem(KEY, '{not json');
    expect(freshInstance().codes()).toEqual([]);
    localStorage.setItem(KEY, JSON.stringify([1, 'a']));
    expect(freshInstance().codes()).toEqual([]);
    localStorage.setItem(KEY, JSON.stringify({ a: 1 }));
    expect(freshInstance().codes()).toEqual([]);
  });

  it('starts empty and keeps working in memory when storage reads throw', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const history = freshInstance();
    expect(history.codes()).toEqual([]);
    history.add('x');
    expect(history.codes()).toEqual(['x']);
  });

  it('keeps working in memory when storage writes throw', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    const history = freshInstance();
    history.add('a');
    history.add('b');
    history.remove('b');
    expect(history.codes()).toEqual(['a']);
  });

  it('keeps at most 50 codes, dropping the oldest', () => {
    const history = TestBed.inject(LinkHistory);
    for (let i = 1; i <= 51; i++) {
      history.add(`c${i}`);
    }
    const codes = history.codes();
    expect(codes.length).toBe(50);
    expect(codes[0]).toBe('c51');
    expect(codes).not.toContain('c1');
    expect(freshInstance().codes()).toEqual(codes);
  });
});
