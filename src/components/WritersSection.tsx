import { useMemo, useState } from 'react';
import {
  BadgeCheck,
  BookPlus,
  Feather,
  LogIn,
  Plus,
  Search,
  User,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  formatCompactWriterStat,
  matchWriterBooks,
} from '../services/writerService';
import { formatBookViewCount } from '../services/libraryService';
import type { Book, WriterProfile } from '../types';
import { WriterProfileView } from './WriterProfileView';

interface WritersSectionProps {
  writers: WriterProfile[];
  books: Book[];
  selectedWriterKey: string | null;
  currentUserWriter: WriterProfile | null;
  followedWriterIds: string[];
  followBusyWriterId: string | null;
  currentUserId: string | null;
  isAdmin: boolean;
  preferStyledCover?: boolean;
  onSelectWriter: (writerHandleOrId: string | null) => void;
  onOpenCreateWriter: (prefillName?: string) => void;
  onEditWriter: (writer: WriterProfile) => void;
  onOpenMyProfile: () => void;
  onOpenUploadBook: (writer?: WriterProfile | null) => void;
  onRequireAuth: () => void;
  onToggleFollow: (writer: WriterProfile) => void;
  onOpenBook: (book: Book) => void;
  onEditBook?: (book: Book) => void;
  onDeleteBook?: (bookId: string) => Promise<void> | void;
  onNotify: (msg: string) => void;
}

export function WritersSection({
  writers,
  books,
  selectedWriterKey,
  currentUserWriter,
  followedWriterIds,
  followBusyWriterId,
  currentUserId,
  isAdmin,
  preferStyledCover = false,
  onSelectWriter,
  onOpenCreateWriter,
  onEditWriter,
  onOpenMyProfile,
  onOpenUploadBook,
  onRequireAuth,
  onToggleFollow,
  onOpenBook,
  onEditBook,
  onDeleteBook,
  onNotify,
}: WritersSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const activeWriter = useMemo(() => {
    if (!selectedWriterKey) return null;
    const normKey = selectedWriterKey.replace(/^@+/, '').trim().toLowerCase();
    return (
      writers.find(
        (w) =>
          w.id.toLowerCase() === normKey ||
          w.handle.toLowerCase() === normKey ||
          w.name.trim().toLowerCase() === normKey
      ) || null
    );
  }, [selectedWriterKey, writers]);

  const filteredWriters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return writers;
    return writers.filter(
      (w) =>
        w.name.toLowerCase().includes(q) ||
        w.handle.toLowerCase().includes(q) ||
        w.bio.toLowerCase().includes(q)
    );
  }, [writers, searchQuery]);

  if (activeWriter) {
    const matchedBooks = matchWriterBooks(activeWriter, books);
    return (
      <WriterProfileView
        writer={activeWriter}
        writerBooks={matchedBooks}
        currentUserId={currentUserId}
        isAdmin={isAdmin}
        isFollowing={followedWriterIds.includes(activeWriter.id)}
        followBusy={followBusyWriterId === activeWriter.id}
        preferStyledCover={preferStyledCover}
        onBack={() => onSelectWriter(null)}
        onOpenBook={onOpenBook}
        onToggleFollow={onToggleFollow}
        onEditWriter={onEditWriter}
        onOpenUploadBook={(w) => onOpenUploadBook(w)}
        onEditBook={onEditBook}
        onDeleteBook={onDeleteBook}
        onRequireAuth={onRequireAuth}
        onNotify={onNotify}
      />
    );
  }

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-7 sm:py-9">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 mb-6 border-b border-[#E5E0D5] dark:border-[#2E2C29]">
        <div>
          <p className="text-xs tracking-widest uppercase text-[#78716C] dark:text-[#A8A29E] mb-1">
            Akoonnada Soo-geliyayaasha · maktabada.so
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#1C1917] dark:text-[#F5F2EB] tracking-tight">
            Qorayaasha &amp; Soo-geliyayaasha
          </h1>
          <p className="text-sm text-[#57534E] dark:text-[#A8A29E] mt-1 max-w-2xl">
            Dadka buugagga ku soo biiriya maktabada.so. Furo boggaaga gaarka ah, soo geli buugag cusub, oo hel akhristayaal ku raaca.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="relative w-full sm:w-60">
            <Search className="w-4 h-4 text-[#78716C] dark:text-[#A8A29E] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Raadi akoon ama @handle..."
              aria-label="Raadi akoonnada soo-geliyayaasha"
              className="w-full pl-9 pr-3.5 py-2 bg-white dark:bg-[#1C1B19] border border-[#D6CEBE] dark:border-[#383531] rounded-lg text-xs sm:text-sm text-[#1C1917] dark:text-[#F5F2EB] placeholder:text-[#A8A29E] dark:placeholder:text-[#78716C] focus:outline-none focus:ring-2 focus:ring-[#14532D]/30"
            />
          </div>

          {!currentUserId ? (
            <button
              type="button"
              onClick={onRequireAuth}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold bg-[#14532D] dark:bg-[#15803D] text-white rounded-lg hover:bg-[#0F3F22] dark:hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0"
            >
              <LogIn className="w-4 h-4" />
              <span>Soo Gal &amp; Soo Geli Buug</span>
            </button>
          ) : currentUserWriter ? (
            <>
              <button
                type="button"
                onClick={onOpenMyProfile}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium bg-white dark:bg-[#1C1B19] border border-[#D6CEBE] dark:border-[#383531] text-[#1C1917] dark:text-[#F5F2EB] rounded-lg hover:bg-[#EFECE5] dark:hover:bg-[#292724] transition-colors whitespace-nowrap shrink-0"
              >
                <User className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80]" />
                <span>Boggaaga (@{currentUserWriter.handle})</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenUploadBook(currentUserWriter)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold bg-[#14532D] dark:bg-[#15803D] text-white rounded-lg hover:bg-[#0F3F22] dark:hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0"
              >
                <BookPlus className="w-4 h-4" />
                <span>Soo Geli Buug</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => onOpenCreateWriter()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold bg-[#14532D] dark:bg-[#15803D] text-white rounded-lg hover:bg-[#0F3F22] dark:hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Samee Boggaaga Qoraa</span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => onOpenCreateWriter()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#D6CEBE] dark:border-[#383531] bg-white dark:bg-[#1C1B19] text-[#1C1917] dark:text-[#F5F2EB] rounded-lg hover:bg-[#EFECE5] dark:hover:bg-[#292724] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Akoon Admin</span>
            </button>
          )}
        </div>
      </div>

      {/* Signed-in User without a Creator Page CTA Banner */}
      {currentUserId && !currentUserWriter && (
        <div className="mb-7 bg-white dark:bg-[#1C1B19] border border-[#14532D]/30 dark:border-[#22C55E]/30 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-wider uppercase text-[#14532D] dark:text-[#4ADE80] mb-1">
              Akoonka Soo-gelinta Buugagga
            </p>
            <h2 className="font-serif text-lg sm:text-xl font-semibold text-[#1C1917] dark:text-[#F5F2EB]">
              Ma doonaysaa inaad buugag ku soo biiriso maktabada.so?
            </h2>
            <p className="text-xs sm:text-sm text-[#57534E] dark:text-[#A8A29E] mt-1">
              Abuur boggaaga gaarka ah (banner, sawirka profile-ka, @username, iyo bio) ka dibna si toos ah u soo geli buugaggaada.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenCreateWriter()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold bg-[#14532D] dark:bg-[#15803D] text-white rounded-lg hover:bg-[#0F3F22] dark:hover:bg-[#166534] transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Samee Boggaaga Hadda</span>
            </button>
          </div>
        </div>
      )}

      {/* Registered Creator / Uploader Profiles Grid */}
      {filteredWriters.length === 0 ? (
        <div className="bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-xl p-12 text-center">
          <Feather className="w-8 h-8 text-[#78716C] dark:text-[#A8A29E] mx-auto mb-3" />
          <h2 className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F5F2EB] mb-2">
            {searchQuery.trim()
              ? 'Akoon u dhigma raadintaada lama helin'
              : 'Weli bogag qoraa lama abuurin'}
          </h2>
          <p className="text-sm text-[#57534E] dark:text-[#A8A29E] max-w-md mx-auto mb-5">
            {searchQuery.trim()
              ? 'Isku day magac ama @handle kale si aad u hesho soo-geliyaha.'
              : 'Noqo qofkii ugu horreeyay ee furta bogga soo-gelinta buugagga ee maktabada.so.'}
          </p>
          {!searchQuery.trim() && (
            <button
              type="button"
              onClick={() => (currentUserId ? onOpenCreateWriter() : onRequireAuth())}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#14532D] dark:bg-[#15803D] text-white rounded-lg hover:bg-[#0F3F22] dark:hover:bg-[#166534] transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{currentUserId ? 'Abuur Boggaaga Koowaad' : 'Soo Gal Hadda'}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredWriters.map((writer) => {
            const writerBooks = matchWriterBooks(writer, books);
            const totalViews = writerBooks.reduce((sum, b) => sum + (b.viewCount || 0), 0);
            const isFollowing = followedWriterIds.includes(writer.id);
            const busy = followBusyWriterId === writer.id;
            const isOwnProfile = Boolean(currentUserId && writer.ownerUid === currentUserId);

            return (
              <article
                key={writer.id}
                className="bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-sm"
              >
                <button
                  type="button"
                  onClick={() => onSelectWriter(writer.handle)}
                  className="text-left block w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
                >
                  <div className="relative h-24 bg-gradient-to-br from-[#14532D] via-[#1C3A2B] to-[#78350F] overflow-hidden">
                    {writer.bannerUrl && (
                      <img
                        src={writer.bannerUrl}
                        alt={`${writer.name} banner`}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>

                  <div className="px-5 pt-0 pb-3">
                    <div className="-mt-8 mb-2.5 flex items-end justify-between">
                      <div className="w-16 h-16 rounded-full overflow-hidden ring-4 ring-white dark:ring-[#1C1B19] bg-[#EFECE5] dark:bg-[#292724] flex items-center justify-center shrink-0">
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
                      {isOwnProfile ? (
                        <span className="text-[11px] font-medium text-[#14532D] dark:text-[#4ADE80]">
                          Akoonkaaga
                        </span>
                      ) : !writer.published ? (
                        <span className="text-[11px] font-medium text-[#92400E] dark:text-[#FBBF24]">
                          Qarsoon
                        </span>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <h2 className="font-serif text-lg font-semibold text-[#1C1917] dark:text-[#F5F2EB] truncate">
                        {writer.name}
                      </h2>
                      {writer.verified && (
                        <BadgeCheck className="w-4 h-4 text-[#D97706] dark:text-[#FBBF24] shrink-0" />
                      )}
                    </div>
                    <p className="text-xs font-mono text-[#78716C] dark:text-[#A8A29E]">
                      @{writer.handle}
                    </p>

                    <p className="mt-2 text-xs text-[#57534E] dark:text-[#D6D3CD] line-clamp-2 min-h-[2.25rem]">
                      {writer.bio || `Soo-geliye ka tirsan maktabada.so (${writerBooks.length} buug).`}
                    </p>
                  </div>
                </button>

                <div className="mt-auto px-5 py-3 border-t border-[#EFECE5] dark:border-[#2E2C29] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-[#78716C] dark:text-[#A8A29E] truncate">
                    <span>{writerBooks.length} Buug</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatCompactWriterStat(writer.followerCount)} Followers</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatBookViewCount(totalViews)} Views</span>
                  </div>

                  {isOwnProfile ? (
                    <button
                      type="button"
                      onClick={() => onOpenUploadBook(writer)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#14532D] dark:bg-[#15803D] text-white rounded-lg hover:bg-[#0F3F22] dark:hover:bg-[#166534] transition-colors shrink-0 whitespace-nowrap"
                    >
                      <BookPlus className="w-3.5 h-3.5" />
                      <span>Soo Geli</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onToggleFollow(writer)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors shrink-0 disabled:opacity-60 ${
                        isFollowing
                          ? 'bg-[#EFECE5] dark:bg-[#292724] text-[#1C1917] dark:text-[#F5F2EB] border border-[#D6CEBE] dark:border-[#383531]'
                          : 'bg-[#14532D] dark:bg-[#15803D] text-white hover:bg-[#0F3F22] dark:hover:bg-[#166534]'
                      }`}
                    >
                      {isFollowing ? (
                        <UserCheck className="w-3.5 h-3.5 text-[#14532D] dark:text-[#4ADE80]" />
                      ) : (
                        <UserPlus className="w-3.5 h-3.5" />
                      )}
                      <span>{isFollowing ? 'Following' : 'Follow'}</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
