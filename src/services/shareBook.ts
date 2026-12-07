import type { Book } from '../types';

export type ShareBookResult = 'shared' | 'copied' | 'cancelled' | 'failed';

export function buildBookShareUrl(bookId: string): string {
  if (typeof window === 'undefined') {
    return `/?openBook=${encodeURIComponent(bookId)}`;
  }
  const url = new URL(window.location.pathname || '/', window.location.origin);
  url.searchParams.set('openBook', bookId);
  return url.toString();
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy execCommand copy
    }
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export async function shareBook(book: Pick<Book, 'id' | 'title' | 'author'>): Promise<ShareBookResult> {
  const url = buildBookShareUrl(book.id);
  const title = book.title;
  const text = book.author
    ? `${book.title} — ${book.author} · maktabada.so`
    : `${book.title} · maktabada.so`;

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
      // If Web Share fails (e.g. iframe permission restriction or desktop browser), fall back to clipboard
    }
  }

  const copied = await copyTextToClipboard(url);
  return copied ? 'copied' : 'failed';
}

export function getShareResultToast(result: ShareBookResult): string | null {
  if (result === 'shared') return 'Buugga waa la wadaagay.';
  if (result === 'copied') return 'Link-ga buugga waa la koobiyay (copied).';
  if (result === 'failed') return 'Link-ga buugga lama wadaagi karin.';
  return null;
}
