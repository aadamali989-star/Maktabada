import { useRef } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Eye, Star } from 'lucide-react';
import type { Book, WriterProfile } from '../types';
import { formatBookViewCount } from '../services/libraryService';
import { findWriterForBook } from '../services/writerService';
import { BookCover } from './BookCover';

interface HorizontalBookRailProps {
  title: string;
  subtitle?: string;
  books: Book[];
  writers?: WriterProfile[];
  preferStyledCover?: boolean;
  showRankBadges?: boolean;
  showOriginalsMark?: boolean;
  onSeeAll?: () => void;
  onOpenBook: (book: Book) => void;
  onSelectAuthor?: (writerKey: string) => void;
  onPrefetch?: (book: Book) => void;
}

export function HorizontalBookRail({
  title,
  subtitle,
  books,
  writers = [],
  preferStyledCover = false,
  showRankBadges = false,
  showOriginalsMark = false,
  onSeeAll,
  onOpenBook,
  onSelectAuthor,
  onPrefetch,
}: HorizontalBookRailProps) {
  const railRef = useRef<HTMLDivElement | null>(null);

  if (books.length === 0) {
    return null;
  }

  const scrollByAmount = (direction: -1 | 1) => {
    const el = railRef.current;
    if (!el) return;
    const distance = Math.max(240, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  return (
    <section
      aria-label={title}
      className="max-w-7xl mx-auto px-4 sm:px-6 pt-3 pb-4"
    >
      {/* Header Row matching Screenshot Hierarchy */}
      <div className="flex items-end justify-between gap-3 mb-3.5">
        <div className="min-w-0">
          <h2 className="font-serif text-xl sm:text-2xl font-semibold text-[#1C1917] dark:text-[#F5F2EB] tracking-tight truncate">
            {title}
          </h2>
          {subtitle && (
            <p className="text-xs sm:text-sm text-[#78716C] dark:text-[#A8A29E] mt-0.5 line-clamp-1">
              {subtitle}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-1">
            <button
              type="button"
              onClick={() => scrollByAmount(-1)}
              aria-label={`U dhaqaaq bidix: ${title}`}
              className="p-1.5 rounded-lg border border-[#E5E0D5] dark:border-[#2E2C29] bg-white dark:bg-[#1C1B19] text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#292724] transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollByAmount(1)}
              aria-label={`U dhaqaaq midig: ${title}`}
              className="p-1.5 rounded-lg border border-[#E5E0D5] dark:border-[#2E2C29] bg-white dark:bg-[#1C1B19] text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#292724] transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {onSeeAll && (
            <button
              type="button"
              onClick={onSeeAll}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs sm:text-sm font-medium text-[#14532D] dark:text-[#4ADE80] hover:underline whitespace-nowrap shrink-0"
            >
              <span>Eeg Dhammaan</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Horizontal Book Card Rail */}
      <div
        ref={railRef}
        className="flex items-stretch gap-3 sm:gap-4 overflow-x-auto pb-2 snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {books.map((book, index) => {
          const creatorWriter = findWriterForBook(book, writers);
          const avgRating =
            book.ratingCount && book.ratingCount > 0 && typeof book.ratingSum === 'number'
              ? book.ratingSum / book.ratingCount
              : 0;
          const filledStars = Math.round(avgRating);

          return (
            <article
              key={book.id}
              onMouseEnter={() => onPrefetch?.(book)}
              className="group w-[148px] sm:w-[172px] lg:w-[184px] shrink-0 snap-start flex flex-col"
            >
              {/* Cover Image */}
              <button
                type="button"
                onClick={() => onOpenBook(book)}
                aria-label={`Fur buugga ${book.title}`}
                className="relative w-full rounded-xl overflow-hidden border border-[#E5E0D5] dark:border-[#2E2C29] bg-[#EFECE5] dark:bg-[#1C1B19] shadow-xs transition-transform duration-200 group-hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
              >
                <BookCover
                  src={book.coverUrl}
                  title={book.title}
                  author={book.author}
                  category={book.category}
                  size="sm"
                  preferStyledFallback={preferStyledCover}
                />

                {showOriginalsMark && (
                  <span
                    aria-hidden="true"
                    className="absolute top-2 left-2 w-7 h-7 rounded-lg bg-[#14532D] text-white shadow-sm flex items-center justify-center"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                  </span>
                )}

                {showRankBadges && (
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#1C1917]/90 dark:bg-[#14532D] text-white text-[11px] font-mono font-semibold tabular-nums shadow-sm">
                    #{index + 1}
                  </span>
                )}
              </button>

              {/* Card Metadata */}
              <div className="pt-2.5 flex-1 flex flex-col min-w-0">
                <div className="mb-1">
                  <span className="inline-block max-w-full px-2 py-0.5 rounded-md border border-[#E5E0D5] dark:border-[#2E2C29] bg-white dark:bg-[#1C1B19] text-[10px] font-medium text-[#14532D] dark:text-[#4ADE80] truncate">
                    {book.category}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenBook(book)}
                  className="text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] rounded"
                >
                  <h3 className="font-serif text-sm sm:text-[15px] font-semibold text-[#1C1917] dark:text-[#F5F2EB] leading-snug line-clamp-2 group-hover:text-[#14532D] dark:group-hover:text-[#4ADE80] transition-colors">
                    {book.title}
                  </h3>
                </button>

                {creatorWriter && onSelectAuthor ? (
                  <button
                    type="button"
                    onClick={() => onSelectAuthor(creatorWriter.handle)}
                    className="text-left text-xs text-[#78716C] dark:text-[#A8A29E] hover:text-[#14532D] dark:hover:text-[#4ADE80] hover:underline truncate mt-0.5"
                  >
                    {book.author}
                  </button>
                ) : (
                  <p className="text-xs text-[#78716C] dark:text-[#A8A29E] truncate mt-0.5">
                    {book.author}
                  </p>
                )}

                {/* Rating & Views Footer */}
                <div className="mt-auto pt-2 flex items-center gap-2 text-[11px] font-mono tabular-nums text-[#78716C] dark:text-[#A8A29E]">
                  <span className="inline-flex items-center gap-0.5 shrink-0">
                    <Star
                      className={`w-3 h-3 ${
                        filledStars > 0
                          ? 'text-[#D97706] fill-[#D97706]'
                          : 'text-[#D6CEBE] dark:text-[#383531]'
                      }`}
                    />
                    <span className="text-[#1C1917] dark:text-[#F5F2EB] font-medium">
                      {avgRating > 0 ? avgRating.toFixed(1) : '0.0'}
                    </span>
                    <span>({book.ratingCount || 0})</span>
                  </span>

                  <span aria-hidden="true">·</span>

                  <span className="inline-flex items-center gap-1 truncate">
                    <Eye className="w-3 h-3 shrink-0" />
                    <span>{formatBookViewCount(book.viewCount)}</span>
                  </span>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
