import { BadgeCheck, BookOpen, ChevronRight } from 'lucide-react';
import type { Book, WriterProfile } from '../types';
import { formatCompactWriterStat, matchWriterBooks } from '../services/writerService';

interface WritersToDiscoverProps {
  writers: WriterProfile[];
  books: Book[];
  onSelectWriter: (writerHandleOrId: string) => void;
  onSeeAll: () => void;
}

export function WritersToDiscover({
  writers,
  books,
  onSelectWriter,
  onSeeAll,
}: WritersToDiscoverProps) {
  if (writers.length === 0) {
    return null;
  }

  const featuredWriters = writers.slice(0, 6);

  return (
    <section
      aria-label="Qorayaasha & Soo-geliyayaasha la sahminayo"
      className="max-w-7xl mx-auto px-4 sm:px-6 pt-3 pb-6"
    >
      <div className="flex items-end justify-between gap-3 pb-3 mb-4 border-b border-[#E5E0D5]/80 dark:border-[#2E2C29]">
        <div>
          <h2 className="font-serif text-xl sm:text-2xl font-semibold text-[#1C1917] dark:text-[#F5F2EB] tracking-tight">
            Qorayaasha La Sahminayo
          </h2>
          <p className="text-xs sm:text-sm text-[#78716C] dark:text-[#A8A29E] mt-0.5">
            Baro dadka iyo qorayaasha buugagga ku soo biiriya maktabada.so.
          </p>
        </div>

        <button
          type="button"
          onClick={onSeeAll}
          className="inline-flex items-center gap-1 px-2 py-1.5 text-xs sm:text-sm font-medium text-[#14532D] dark:text-[#4ADE80] hover:underline whitespace-nowrap shrink-0"
        >
          <span>Eeg Dhammaan</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Two-column responsive grid of fully clickable writer cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
        {featuredWriters.map((writer) => {
          const writerBooks = matchWriterBooks(writer, books);
          return (
            <button
              key={writer.id}
              type="button"
              onClick={() => onSelectWriter(writer.handle)}
              className="group w-full text-left bg-[#FFFDF9] dark:bg-[#1C1B19] border border-[#DFD8CA] dark:border-[#2E2C29] hover:border-[#14532D]/45 dark:hover:border-[#4ADE80]/45 rounded-xl p-4 sm:p-5 flex items-center gap-4 shadow-[0_2px_10px_-6px_rgba(28,25,23,0.12)] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
            >
              {/* Circular Profile Image */}
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full overflow-hidden ring-2 ring-[#E5E0D5] dark:ring-[#2E2C29] bg-[#EFECE5] dark:bg-[#292724] flex items-center justify-center shrink-0">
                {writer.avatarUrl ? (
                  <img
                    src={writer.avatarUrl}
                    alt={writer.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="font-serif text-xl font-semibold text-[#14532D] dark:text-[#4ADE80]">
                    {writer.name.slice(0, 1).toUpperCase()}
                  </span>
                )}
              </div>

              {/* Writer Identity & Published Stories Count */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="font-serif text-base sm:text-lg font-semibold text-[#1C1917] dark:text-[#F5F2EB] truncate group-hover:text-[#14532D] dark:group-hover:text-[#4ADE80] transition-colors">
                    {writer.name}
                  </h3>
                  {writer.verified && (
                    <BadgeCheck className="w-4 h-4 text-[#D97706] dark:text-[#FBBF24] shrink-0" />
                  )}
                </div>

                <p className="text-xs font-mono text-[#78716C] dark:text-[#A8A29E] truncate">
                  @{writer.handle}
                </p>

                {writer.bio && (
                  <p className="mt-1 text-xs text-[#57534E] dark:text-[#D6D3CD] line-clamp-1">
                    {writer.bio}
                  </p>
                )}

                <div className="mt-2 flex items-center gap-3 text-[11px] font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
                  <span className="inline-flex items-center gap-1 text-[#14532D] dark:text-[#4ADE80] font-medium">
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                    <span>{writerBooks.length} Buug</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatCompactWriterStat(writer.followerCount)} Followers</span>
                </div>
              </div>

              <ChevronRight className="w-4 h-4 text-[#A8A29E] dark:text-[#78716C] group-hover:text-[#14532D] dark:group-hover:text-[#4ADE80] shrink-0 transition-colors" />
            </button>
          );
        })}
      </div>
    </section>
  );
}
