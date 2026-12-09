import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Share2,
  Star,
} from 'lucide-react';
import type { Book, ReadingProgress, WriterProfile } from '../types';
import { BookCover } from './BookCover';
import { formatBookViewCount } from '../services/libraryService';
import { findWriterForBook } from '../services/writerService';
import { getShareResultToast, shareBook } from '../services/shareBook';
import { estimateBookChapterCount } from '../utils/bookChapters';

interface TopViewedSpotlightProps {
  books: Book[];
  writers?: WriterProfile[];
  readingProgressMap?: Record<string, ReadingProgress>;
  preferStyledCover?: boolean;
  onRead: (book: Book) => void;
  onPrefetch?: (book: Book) => void;
  onSelectAuthor?: (writerKey: string) => void;
  onNotify?: (msg: string) => void;
}

const MAX_SPOTLIGHT_SLIDES = 5;
const AUTO_ADVANCE_MS = 6500;

export function TopViewedSpotlight({
  books,
  writers = [],
  readingProgressMap = {},
  preferStyledCover = false,
  onRead,
  onPrefetch,
  onSelectAuthor,
  onNotify,
}: TopViewedSpotlightProps) {
  const spotlightBooks = useMemo(() => {
    const candidates = books.filter((b) => b.published);
    const pool = candidates.length > 0 ? candidates : books;
    return [...pool]
      .sort((a, b) => {
        const viewDiff = (b.viewCount || 0) - (a.viewCount || 0);
        if (viewDiff !== 0) return viewDiff;
        const countDiff = (b.ratingCount || 0) - (a.ratingCount || 0);
        if (countDiff !== 0) return countDiff;
        return (b.ratingSum || 0) - (a.ratingSum || 0);
      })
      .slice(0, MAX_SPOTLIGHT_SLIDES);
  }, [books]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [justSharedId, setJustSharedId] = useState<string | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  const safeIndex =
    spotlightBooks.length > 0 ? Math.min(activeIndex, spotlightBooks.length - 1) : 0;

  const goToIndex = useCallback(
    (nextIndex: number) => {
      if (spotlightBooks.length === 0) return;
      const wrapped =
        ((nextIndex % spotlightBooks.length) + spotlightBooks.length) % spotlightBooks.length;
      setActiveIndex(wrapped);
    },
    [spotlightBooks.length]
  );

  // Auto-advance spotlight slides gently unless user hovers/focuses or prefers reduced motion
  useEffect(() => {
    if (spotlightBooks.length <= 1 || paused) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % spotlightBooks.length);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [spotlightBooks.length, paused]);

  if (spotlightBooks.length === 0) {
    return null;
  }

  const activeBook = spotlightBooks[safeIndex];
  const creatorWriter = findWriterForBook(activeBook, writers);
  const chapterCount = estimateBookChapterCount(activeBook);
  const progress = readingProgressMap[activeBook.id];
  const hasProgress = Boolean(progress && (progress.percentage > 0 || progress.currentPage > 1));
  const avgRating =
    activeBook.ratingCount && activeBook.ratingCount > 0 && typeof activeBook.ratingSum === 'number'
      ? activeBook.ratingSum / activeBook.ratingCount
      : 0;
  const filledStars = Math.round(avgRating);

  const handleShare = async () => {
    const result = await shareBook(activeBook);
    if (result === 'shared' || result === 'copied') {
      setJustSharedId(activeBook.id);
      window.setTimeout(() => setJustSharedId((prev) => (prev === activeBook.id ? null : prev)), 2000);
    }
    const msg = getShareResultToast(result);
    if (msg) onNotify?.(msg);
  };

  return (
    <section
      aria-label="Buugagga ugu fiirinta badan (Spotlight)"
      onMouseEnter={() => {
        setPaused(true);
        onPrefetch?.(activeBook);
      }}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      className="max-w-7xl mx-auto px-4 sm:px-6 pt-3 pb-4"
    >
      {/* Atmospheric Spotlight Showcase Card */}
      <div
        onTouchStart={(e) => {
          touchStartXRef.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          const startX = touchStartXRef.current;
          touchStartXRef.current = null;
          if (startX === null || spotlightBooks.length <= 1) return;
          const endX = e.changedTouches[0]?.clientX ?? startX;
          const deltaX = endX - startX;
          if (Math.abs(deltaX) >= 40) {
            goToIndex(deltaX < 0 ? safeIndex + 1 : safeIndex - 1);
          }
        }}
        className="relative overflow-hidden rounded-2xl border border-[#DFD8CA] dark:border-[#2E2C29] bg-gradient-to-br from-[#FFFDF9] via-[#FAF7F0] to-[#F2ECE0] dark:from-[#1D1C19] dark:via-[#181A17] dark:to-[#131614] shadow-[0_12px_32px_-16px_rgba(28,25,23,0.16)] dark:shadow-[0_16px_36px_-18px_rgba(0,0,0,0.55)]"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#14532D]/80 via-[#14532D]/35 to-transparent dark:from-[#4ADE80]/60 dark:via-[#4ADE80]/20"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_12%_18%,rgba(20,83,45,0.06),transparent_52%),radial-gradient(circle_at_88%_82%,rgba(154,52,18,0.05),transparent_48%)] dark:bg-[radial-gradient(circle_at_12%_18%,rgba(34,197,94,0.09),transparent_52%),radial-gradient(circle_at_88%_82%,rgba(217,119,6,0.08),transparent_48%)]"
        />

        <div className="relative p-4 sm:p-7 flex flex-row items-start sm:items-stretch gap-4 sm:gap-8">
          {/* Left Cover Artwork */}
          <button
            type="button"
            onClick={() => onRead(activeBook)}
            onPointerEnter={() => onPrefetch?.(activeBook)}
            aria-label={`Akhri ${activeBook.title}`}
            className="group w-[108px] min-[400px]:w-[126px] sm:w-44 lg:w-48 shrink-0 self-start sm:self-center rounded-xl overflow-hidden shadow-[0_14px_28px_-10px_rgba(28,25,23,0.32)] dark:shadow-[0_16px_32px_-10px_rgba(0,0,0,0.7)] ring-1 ring-black/10 dark:ring-white/10 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
          >
            <BookCover
              src={activeBook.coverUrl}
              title={activeBook.title}
              author={activeBook.author}
              category={activeBook.category}
              size="md"
              preferStyledFallback={preferStyledCover}
            />
          </button>

          {/* Right Book Details & Primary CTA */}
          <div className="flex-1 min-w-0 flex flex-col justify-center text-left">
            <div className="flex flex-wrap items-center justify-start gap-x-2 gap-y-0.5 text-[11px] sm:text-xs mb-1.5 sm:mb-2">
              <span className="font-semibold tracking-wide text-[#14532D] dark:text-[#4ADE80]">
                Xulashada Muuqata · #{safeIndex + 1}
              </span>
              {activeBook.category && (
                <>
                  <span aria-hidden="true" className="text-[#A8A29E] dark:text-[#57534E]">
                    ·
                  </span>
                  <span className="font-medium text-[#57534E] dark:text-[#D6D3CD]">
                    {activeBook.category}
                  </span>
                </>
              )}
            </div>

            <h2 className="font-serif text-base min-[400px]:text-lg sm:text-2xl lg:text-[1.9rem] font-semibold text-[#1C1917] dark:text-[#F5F2EB] leading-[1.18] tracking-tight line-clamp-2 max-w-2xl">
              {activeBook.title}
            </h2>

            <div className="mt-1 sm:mt-1.5 mb-2 sm:mb-3 flex flex-wrap items-center justify-start gap-x-1.5 sm:gap-x-2 gap-y-0.5 text-xs sm:text-sm">
              <span className="font-medium text-[#57534E] dark:text-[#A8A29E] truncate max-w-full">
                {activeBook.author}
              </span>
              {creatorWriter && onSelectAuthor && (
                <>
                  <span aria-hidden="true" className="text-[#78716C] dark:text-[#A8A29E]">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectAuthor(creatorWriter.handle)}
                    className="font-medium text-[#14532D] dark:text-[#4ADE80] hover:underline"
                  >
                    @{creatorWriter.handle}
                  </button>
                </>
              )}
            </div>

            <p className="text-[11px] sm:text-sm text-[#44403C] dark:text-[#D6D3CD] leading-relaxed line-clamp-2 sm:line-clamp-3 max-w-2xl mb-2.5 sm:mb-3.5">
              {activeBook.description ||
                'Buug ka mid ah buugagga loogu akhriska iyo fiirinta badan yahay kaydka maktabada.so.'}
            </p>

            {/* Chapters + Rating + Views Row */}
            <div className="flex flex-wrap items-center justify-start gap-x-2 sm:gap-x-3 gap-y-1 text-[11px] sm:text-xs font-mono tabular-nums text-[#57534E] dark:text-[#D6D3CD] mb-3.5 sm:mb-4">
              <span className="inline-flex items-center gap-1 text-[#1C1917] dark:text-[#F5F2EB] font-medium">
                <span>{chapterCount} {chapterCount === 1 ? 'cutub' : 'cutubyo'}</span>
              </span>

              <span aria-hidden="true" className="h-3 w-px bg-[#D6CEBE] dark:bg-[#383531]" />

              <span
                className="inline-flex items-center gap-1"
                aria-label={`Qiimaynta ${avgRating.toFixed(1)} ka mid ah 5, ${activeBook.ratingCount || 0} qof`}
              >
                <span className="inline-flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star
                      key={star}
                      className={`w-3 h-3 sm:w-3.5 sm:h-3.5 ${
                        star <= filledStars
                          ? 'text-[#D97706] fill-[#D97706]'
                          : 'text-[#D6CEBE] dark:text-[#383531]'
                      }`}
                    />
                  ))}
                </span>
                <span className="ml-0.5 text-[#1C1917] dark:text-[#F5F2EB] font-medium">
                  {activeBook.ratingCount ? activeBook.ratingCount : '0'}
                </span>
              </span>

              <span aria-hidden="true" className="h-3 w-px bg-[#D6CEBE] dark:bg-[#383531]" />

              <span
                title={`${Math.max(0, activeBook.viewCount ?? 0).toLocaleString()} qof ayaa fiirisay`}
                className="inline-flex items-center gap-1 text-[#1C1917] dark:text-[#F5F2EB] font-medium"
              >
                <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#14532D] dark:text-[#4ADE80]" />
                <span>{formatBookViewCount(activeBook.viewCount)} fiirin</span>
              </span>

              {hasProgress && progress && (
                <>
                  <span aria-hidden="true" className="h-3 w-px bg-[#D6CEBE] dark:bg-[#383531]" />
                  <span className="text-[#14532D] dark:text-[#4ADE80]">
                    {progress.percentage}% la akhriyay
                  </span>
                </>
              )}
            </div>

            {/* Action Row */}
            <div className="flex flex-wrap items-center justify-start gap-2 sm:gap-2.5">
              <button
                type="button"
                onClick={() => onRead(activeBook)}
                className="inline-flex items-center justify-center gap-1.5 sm:gap-2 px-4 sm:px-5 py-2 sm:py-2.5 text-xs sm:text-sm font-semibold bg-[#14532D] dark:bg-[#15803D] text-white rounded-xl hover:bg-[#0F3F22] dark:hover:bg-[#166534] shadow-xs transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
              >
                <BookOpen className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span>{hasProgress ? 'Sii Wad Akhriska' : 'Bilow Akhriska'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleShare()}
                aria-label={`Share ${activeBook.title}`}
                className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 sm:py-2.5 text-xs font-medium bg-white/90 dark:bg-[#242320] border border-[#D6CEBE] dark:border-[#383531] text-[#1C1917] dark:text-[#F5F2EB] rounded-xl hover:bg-[#EFECE5] dark:hover:bg-[#2E2C29] transition-colors whitespace-nowrap shrink-0"
              >
                {justSharedId === activeBook.id ? (
                  <Check className="w-3.5 h-3.5 text-[#14532D] dark:text-[#4ADE80]" />
                ) : (
                  <Share2 className="w-3.5 h-3.5" />
                )}
                <span>Share</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Pagination Bar matching reference screenshot (<  === . . . . 1 / 5  >) */}
      {spotlightBooks.length > 1 && (
        <div className="mt-3 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => goToIndex(safeIndex - 1)}
            aria-label="Buuggii hore ee Spotlight"
            className="p-1.5 rounded-lg text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#242320] transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1.5" role="tablist" aria-label="Dooro buugga Spotlight">
            {spotlightBooks.map((item, idx) => {
              const active = idx === safeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={`Buugga ${idx + 1}: ${item.title}`}
                  onClick={() => goToIndex(idx)}
                  className={`h-2 rounded-full transition-all duration-200 ${
                    active
                      ? 'w-7 bg-[#14532D] dark:bg-[#22C55E]'
                      : 'w-2 bg-[#D6CEBE] dark:bg-[#383531] hover:bg-[#A8A29E] dark:hover:bg-[#57534E]'
                  }`}
                />
              );
            })}
          </div>

          <span className="text-xs font-mono tabular-nums text-[#78716C] dark:text-[#A8A29E] min-w-[2.25rem] text-center">
            {safeIndex + 1}/{spotlightBooks.length}
          </span>

          <button
            type="button"
            onClick={() => goToIndex(safeIndex + 1)}
            aria-label="Buugga xiga ee Spotlight"
            className="p-1.5 rounded-lg text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#242320] transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </section>
  );
}
