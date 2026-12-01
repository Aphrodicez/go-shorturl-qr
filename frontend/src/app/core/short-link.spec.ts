import { copyText, shortLink } from './short-link';

describe('short-link', () => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

  function stubClipboard(value: unknown): void {
    Object.defineProperty(navigator, 'clipboard', { value, configurable: true });
  }

  afterEach(() => {
    if (original) {
      Object.defineProperty(navigator, 'clipboard', original);
    } else {
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });

  it('formats the short link from the current origin', () => {
    expect(shortLink('abc1234')).toBe(`${window.location.origin}/abc1234`);
  });

  it('copyText writes to the clipboard and reports success', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard({ writeText });
    await expect(copyText('hello')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello');
  });

  it('copyText reports failure when writeText rejects', async () => {
    stubClipboard({ writeText: vi.fn().mockRejectedValue(new Error('denied')) });
    await expect(copyText('hello')).resolves.toBe(false);
  });

  it('copyText reports failure when the clipboard is unavailable', async () => {
    stubClipboard(undefined);
    await expect(copyText('hello')).resolves.toBe(false);
  });
});
