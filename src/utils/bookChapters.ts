import type { Book } from '../types';

export interface BookChapter {
  index: number;
  title: string;
  startParagraphIndex: number;
  endParagraphIndex: number;
  percentage: number;
}

export function splitBookParagraphs(contentText?: string): string[] {
  return (contentText || '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function isChapterHeadingParagraph(para: string): boolean {
  const trimmed = para.trim();
  if (!trimmed) return false;
  if (/^(cutubka|chapter|qaybta|casharka|baabka)\b/i.test(trimmed)) return true;
  if (/^#{1,3}\s+/.test(trimmed)) return true;
  if (/^(hordhac|arar|gunaanad|gabagabo)\b/i.test(trimmed) && trimmed.length <= 60) return true;
  return trimmed.length >= 3 && trimmed.length <= 70 && !/[.!?…]$/.test(trimmed);
}

export function cleanHeadingLabel(raw: string): string {
  return raw.replace(/^#{1,3}\s+/, '').trim();
}

export function parseBookChapters(
  book: Pick<Book, 'title' | 'contentText' | 'description' | 'fileType'>
): BookChapter[] {
  const paragraphs = splitBookParagraphs(book.contentText);
  if (paragraphs.length === 0) {
    return [
      {
        index: 0,
        title: book.title ? `Horudhac · ${book.title}` : 'Cutubka 1',
        startParagraphIndex: 0,
        endParagraphIndex: 0,
        percentage: 0,
      },
    ];
  }

  const headingIndices: number[] = [];
  paragraphs.forEach((para, idx) => {
    if (isChapterHeadingParagraph(para)) {
      headingIndices.push(idx);
    }
  });

  if (headingIndices.length >= 2 || (headingIndices.length === 1 && headingIndices[0] === 0)) {
    const starts = headingIndices[0] === 0 ? headingIndices : [0, ...headingIndices];
    const total = paragraphs.length;
    return starts.map((startIdx, idx) => {
      const nextStart = idx + 1 < starts.length ? starts[idx + 1] : total;
      const rawTitle =
        idx === 0 && headingIndices[0] !== 0
          ? 'Hordhac'
          : cleanHeadingLabel(paragraphs[startIdx]);
      return {
        index: idx,
        title: rawTitle || `Cutubka ${idx + 1}`,
        startParagraphIndex: startIdx,
        endParagraphIndex: Math.max(startIdx, nextStart - 1),
        percentage: total <= 1 ? 0 : Math.round((startIdx / Math.max(1, total - 1)) * 100),
      };
    });
  }

  // No explicit chapter headings: segment longer plain-text books cleanly into readable sections
  const CHUNK_SIZE = 7;
  if (paragraphs.length <= CHUNK_SIZE) {
    return [
      {
        index: 0,
        title: 'Cutubka 1aad',
        startParagraphIndex: 0,
        endParagraphIndex: paragraphs.length - 1,
        percentage: 0,
      },
    ];
  }

  const chapters: BookChapter[] = [];
  for (let start = 0; start < paragraphs.length; start += CHUNK_SIZE) {
    const idx = chapters.length;
    const end = Math.min(paragraphs.length - 1, start + CHUNK_SIZE - 1);
    chapters.push({
      index: idx,
      title: `Qaybta ${idx + 1}`,
      startParagraphIndex: start,
      endParagraphIndex: end,
      percentage: Math.round((start / Math.max(1, paragraphs.length - 1)) * 100),
    });
  }
  return chapters;
}

export function estimateBookChapterCount(
  book: Pick<Book, 'title' | 'contentText' | 'description' | 'fileType'>
): number {
  const paragraphs = splitBookParagraphs(book.contentText);
  if (paragraphs.length > 0) {
    return parseBookChapters(book).length;
  }
  if (book.fileType === 'pdf' || book.fileType === 'epub') {
    return 1;
  }
  return 1;
}
