import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  BookOpen,
  BookPlus,
  Calendar,
  Check,
  Eye,
  FileText,
  Heart,
  ImagePlus,
  Link2,
  Loader2,
  MoreVertical,
  Pencil,
  Send,
  Share2,
  Star,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  buildWriterShareUrl,
  createWriterPost,
  createWriterPostMediaDataUrl,
  deleteWriterPost,
  formatCompactWriterStat,
  readCachedLikedWriterPostIds,
  shareWriterProfile,
  subscribeWriterPosts,
  toggleWriterPostLike,
  writeCachedLikedWriterPostIds,
} from '../services/writerService';
import { extractErrorMessage, formatBookViewCount } from '../services/libraryService';
import { BLUEPRINT_LIMITS, type Book, type WriterPost, type WriterProfile } from '../types';
import { estimateBookChapterCount } from '../utils/bookChapters';
import { BookCover } from './BookCover';

type ProfileTab = 'stories' | 'posts' | 'about';

interface WriterProfileViewProps {
  writer: WriterProfile;
  writerBooks: Book[];
  currentUserId: string | null;
  isAdmin: boolean;
  isFollowing: boolean;
  followBusy?: boolean;
  preferStyledCover?: boolean;
  onBack: () => void;
  onOpenBook: (book: Book) => void;
  onToggleFollow: (writer: WriterProfile) => void;
  onEditWriter: (writer: WriterProfile) => void;
  onOpenUploadBook?: (writer: WriterProfile) => void;
  onEditBook?: (book: Book) => void;
  onDeleteBook?: (bookId: string) => Promise<void> | void;
  onRequireAuth?: () => void;
  onNotify: (msg: string) => void;
}

function formatPostDate(value: unknown): string {
  if (!value) return 'Hadda';
  try {
    if (typeof value === 'number') {
      return new Date(value).toLocaleDateString('so-SO', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
    }
    if (typeof value === 'object' && value !== null && 'toDate' in value) {
      return (value as { toDate: () => Date }).toDate().toLocaleDateString('so-SO', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
    }
  } catch {
    return 'Hadda';
  }
  return 'Hadda';
}

export function WriterProfileView({
  writer,
  writerBooks,
  currentUserId,
  isAdmin,
  isFollowing,
  followBusy = false,
  preferStyledCover = false,
  onBack,
  onOpenBook,
  onToggleFollow,
  onEditWriter,
  onOpenUploadBook,
  onEditBook,
  onDeleteBook,
  onRequireAuth,
  onNotify,
}: WriterProfileViewProps) {
  const [activeTab, setActiveTab] = useState<ProfileTab>('stories');
  const [posts, setPosts] = useState<WriterPost[]>([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [newPostContent, setNewPostContent] = useState('');
  const [newPostMediaUrl, setNewPostMediaUrl] = useState('');
  const [mediaBusy, setMediaBusy] = useState(false);
  const [posting, setPosting] = useState(false);
  const [justShared, setJustShared] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [confirmDeleteBookId, setConfirmDeleteBookId] = useState<string | null>(null);
  const [deletingBookId, setDeletingBookId] = useState<string | null>(null);
  const [likedPostIds, setLikedPostIds] = useState<string[]>(() =>
    readCachedLikedWriterPostIds(currentUserId ?? undefined)
  );
  const [likeBusyPostId, setLikeBusyPostId] = useState<string | null>(null);
  const [failedPostMediaIds, setFailedPostMediaIds] = useState<Record<string, boolean>>({});

  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const postFileInputRef = useRef<HTMLInputElement | null>(null);

  const isOwner = Boolean(currentUserId && writer.ownerUid && writer.ownerUid === currentUserId);
  const canEdit = Boolean(isAdmin || isOwner);
  const totalViews = writerBooks.reduce((sum, b) => sum + (b.viewCount || 0), 0);

  useEffect(() => {
    setLikedPostIds(readCachedLikedWriterPostIds(currentUserId ?? undefined));
  }, [currentUserId]);

  useEffect(() => {
    setActiveTab('stories');
    setConfirmDeleteBookId(null);
    setMoreMenuOpen(false);
    setPostsLoading(true);
    const unsub = subscribeWriterPosts(
      writer.id,
      canEdit,
      (items) => {
        setPosts(items);
        setPostsLoading(false);
      },
      () => {
        setPostsLoading(false);
      }
    );
    return () => unsub();
  }, [writer.id, canEdit]);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [moreMenuOpen]);

  const handleShare = async () => {
    const res = await shareWriterProfile(writer);
    if (res === 'shared' || res === 'copied') {
      setJustShared(true);
      window.setTimeout(() => setJustShared(false), 2000);
    }
    if (res === 'copied') {
      onNotify('Link-ga bogga qoraaga waa la koobiyay.');
    } else if (res === 'failed') {
      onNotify('Link-ga lama wadaagi karin.');
    }
  };

  const handleCopyProfileLink = async () => {
    setMoreMenuOpen(false);
    const url = buildWriterShareUrl(writer.handle);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(url);
        setJustShared(true);
        window.setTimeout(() => setJustShared(false), 2000);
        onNotify('Link-ga bogga qoraaga waa la koobiyay.');
        return;
      } catch {
        // Fallback below
      }
    }
    onNotify('Link-ga lama koobiyayn karin.');
  };

  const handleAttachPostImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMediaBusy(true);
    try {
      const dataUrl = await createWriterPostMediaDataUrl(file);
      setNewPostMediaUrl(dataUrl);
    } catch (err) {
      onNotify(extractErrorMessage(err, 'Sawirka lama soo gelin karin.'));
    } finally {
      setMediaBusy(false);
    }
  };

  const handleCreatePost = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentUserId || !newPostContent.trim()) return;
    setPosting(true);
    try {
      await createWriterPost({
        writerId: writer.id,
        authorName: writer.name,
        content: newPostContent,
        mediaUrl: newPostMediaUrl || undefined,
        createdBy: currentUserId,
        published: true,
      });
      setNewPostContent('');
      setNewPostMediaUrl('');
      onNotify('Qoraalka cusub waa la daabacay.');
    } catch (err) {
      onNotify(`Qoraalka lama daabici karin: ${extractErrorMessage(err)}`);
    } finally {
      setPosting(false);
    }
  };

  const handleToggleLikePost = async (post: WriterPost) => {
    if (!currentUserId) {
      onNotify('Fadlan soo gal akoonkaaga si aad u jeclaato qoraalka.');
      onRequireAuth?.();
      return;
    }
    if (likeBusyPostId === post.id) return;
    setLikeBusyPostId(post.id);

    const wasLiked = likedPostIds.includes(post.id);
    const optimisticIds = wasLiked
      ? likedPostIds.filter((id) => id !== post.id)
      : [...likedPostIds, post.id];
    setLikedPostIds(optimisticIds);
    writeCachedLikedWriterPostIds(currentUserId, optimisticIds);

    setPosts((prev) =>
      prev.map((item) =>
        item.id === post.id
          ? {
              ...item,
              likeCount: Math.max(0, (item.likeCount || 0) + (wasLiked ? -1 : 1)),
            }
          : item
      )
    );

    try {
      const result = await toggleWriterPostLike(currentUserId, writer.id, post.id);
      const syncedIds = result.liked
        ? Array.from(new Set([...likedPostIds, post.id]))
        : likedPostIds.filter((id) => id !== post.id);
      setLikedPostIds(syncedIds);
      writeCachedLikedWriterPostIds(currentUserId, syncedIds);
      setPosts((prev) =>
        prev.map((item) =>
          item.id === post.id ? { ...item, likeCount: result.likeCount } : item
        )
      );
    } catch (err) {
      setLikedPostIds(likedPostIds);
      writeCachedLikedWriterPostIds(currentUserId, likedPostIds);
      setPosts((prev) =>
        prev.map((item) =>
          item.id === post.id ? { ...item, likeCount: post.likeCount || 0 } : item
        )
      );
      onNotify(`Jecel lama kaydin karin: ${extractErrorMessage(err)}`);
    } finally {
      setLikeBusyPostId(null);
    }
  };

  const handleSharePost = async (post: WriterPost) => {
    const url = buildWriterShareUrl(writer.handle);
    const snippet = post.content.slice(0, 140);
    const title = `${writer.name} (@${writer.handle}) — maktabada.so`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text: snippet, url });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(`${snippet}\n\n${url}`);
        onNotify('Qoraalka iyo link-ga waa la koobiyay.');
        return;
      } catch {
        // Ignore
      }
    }
    onNotify('Qoraalka lama wadaagi karin.');
  };

  const handleDeletePost = async (postId: string) => {
    try {
      await deleteWriterPost(writer.id, postId);
      onNotify('Qoraalka waa la tirtiray.');
    } catch (err) {
      onNotify(`Qoraalka lama tirtiri karin: ${extractErrorMessage(err)}`);
    }
  };

  const handleConfirmDeleteBook = async (bookId: string) => {
    if (!onDeleteBook) return;
    setDeletingBookId(bookId);
    try {
      await onDeleteBook(bookId);
      setConfirmDeleteBookId(null);
    } finally {
      setDeletingBookId(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-12">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 mb-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D6CEBE] dark:border-[#383531] bg-white dark:bg-[#1C1B19] text-[#1C1917] dark:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#292724] transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Ku noqo Qorayaasha</span>
        </button>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            {onOpenUploadBook && (
              <button
                type="button"
                onClick={() => onOpenUploadBook(writer)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#14532D] dark:bg-[#15803D] text-white hover:bg-[#0F3F22] dark:hover:bg-[#166534] transition-colors whitespace-nowrap"
              >
                <BookPlus className="w-3.5 h-3.5" />
                <span>Soo Geli Buug</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onEditWriter(writer)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D6CEBE] dark:border-[#383531] bg-white dark:bg-[#1C1B19] text-[#1C1917] dark:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#292724] transition-colors whitespace-nowrap"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Wax ka beddel bogga</span>
            </button>
          </div>
        )}
      </div>

      {/* Editorial Creator Header Card */}
      <div className="bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-xl overflow-visible">
        {/* Banner */}
        <div className="relative h-36 sm:h-52 w-full rounded-t-xl bg-gradient-to-br from-[#14532D] via-[#1C3A2B] to-[#78350F] overflow-hidden">
          {writer.bannerUrl ? (
            <img
              src={writer.bannerUrl}
              alt={`${writer.name} banner`}
              className="w-full h-full object-cover object-center"
            />
          ) : (
            <div
              aria-hidden="true"
              className="w-full h-full opacity-25 bg-[radial-gradient(circle_at_25%_30%,#FDE68A_0%,transparent_55%),radial-gradient(circle_at_80%_70%,#4ADE80_0%,transparent_50%)]"
            />
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent"
          />
        </div>

        {/* Centered Overlapping Avatar + Identity */}
        <div className="px-4 sm:px-8 pb-6 text-center">
          <div className="-mt-12 sm:-mt-14 mb-3 flex justify-center relative z-10">
            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden ring-4 ring-white dark:ring-[#1C1B19] bg-[#EFECE5] dark:bg-[#292724] shadow-md flex items-center justify-center">
              {writer.avatarUrl ? (
                <img
                  src={writer.avatarUrl}
                  alt={writer.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="font-serif text-3xl font-semibold text-[#14532D] dark:text-[#4ADE80]">
                  {writer.name.slice(0, 1).toUpperCase()}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center justify-center gap-1.5">
            <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[#1C1917] dark:text-[#F5F2EB] tracking-tight">
              {writer.name}
            </h1>
            {writer.verified && (
              <span title="Qoraa la hubiyay (Verified)" className="inline-flex shrink-0">
                <BadgeCheck
                  aria-label="Qoraa la hubiyay"
                  className="w-5 h-5 text-[#D97706] dark:text-[#FBBF24]"
                />
              </span>
            )}
          </div>

          <p className="text-xs sm:text-sm font-mono text-[#78716C] dark:text-[#A8A29E] mt-0.5">
            @{writer.handle}
          </p>

          {writer.bio && (
            <p className="max-w-lg mx-auto mt-3 text-sm sm:text-base text-[#44403C] dark:text-[#D6D3CD] leading-relaxed">
              &ldquo;{writer.bio}&rdquo;
            </p>
          )}

          {/* 4-Column Stats Row */}
          <div className="max-w-lg mx-auto mt-5 py-3.5 border-y border-[#E5E0D5] dark:border-[#2E2C29] grid grid-cols-4 gap-2">
            <div>
              <p className="font-mono tabular-nums text-base sm:text-lg font-semibold text-[#1C1917] dark:text-[#F5F2EB]">
                {writerBooks.length}
              </p>
              <p className="text-[11px] sm:text-xs text-[#78716C] dark:text-[#A8A29E]">Buugag</p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-base sm:text-lg font-semibold text-[#1C1917] dark:text-[#F5F2EB]">
                {formatCompactWriterStat(writer.followerCount)}
              </p>
              <p className="text-[11px] sm:text-xs text-[#78716C] dark:text-[#A8A29E]">Followers</p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-base sm:text-lg font-semibold text-[#1C1917] dark:text-[#F5F2EB]">
                {formatCompactWriterStat(writer.followingCount)}
              </p>
              <p className="text-[11px] sm:text-xs text-[#78716C] dark:text-[#A8A29E]">Following</p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-base sm:text-lg font-semibold text-[#1C1917] dark:text-[#F5F2EB]">
                {formatBookViewCount(totalViews)}
              </p>
              <p className="text-[11px] sm:text-xs text-[#78716C] dark:text-[#A8A29E]">Views</p>
            </div>
          </div>

          {/* Primary Actions Row (Follow + Share + More Options Menu) */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
            {isOwner && onOpenUploadBook ? (
              <button
                type="button"
                onClick={() => onOpenUploadBook(writer)}
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 text-xs sm:text-sm font-semibold rounded-xl bg-[#14532D] dark:bg-[#15803D] text-white hover:bg-[#0F3F22] dark:hover:bg-[#166534] transition-colors whitespace-nowrap"
              >
                <BookPlus className="w-4 h-4" />
                <span>Soo Geli Buug Cusub</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={followBusy}
                onClick={() => onToggleFollow(writer)}
                className={`inline-flex items-center justify-center gap-2 px-6 py-2.5 text-xs sm:text-sm font-medium rounded-xl transition-colors disabled:opacity-60 whitespace-nowrap ${
                  isFollowing
                    ? 'bg-[#EFECE5] dark:bg-[#292724] text-[#1C1917] dark:text-[#F5F2EB] border border-[#D6CEBE] dark:border-[#383531] hover:bg-[#E5E0D5] dark:hover:bg-[#33302C]'
                    : 'bg-[#14532D] dark:bg-[#15803D] text-white hover:bg-[#0F3F22] dark:hover:bg-[#166534]'
                }`}
              >
                {followBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isFollowing ? (
                  <UserCheck className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80]" />
                ) : (
                  <UserPlus className="w-4 h-4" />
                )}
                <span>{isFollowing ? 'Following' : 'Follow'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleShare()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-medium rounded-xl border border-[#D6CEBE] dark:border-[#383531] bg-[#F8F6F1] dark:bg-[#242320] text-[#1C1917] dark:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#2E2C29] transition-colors whitespace-nowrap"
            >
              {justShared ? (
                <Check className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80]" />
              ) : (
                <Share2 className="w-4 h-4" />
              )}
              <span>{justShared ? 'La Koobiyay' : 'Share'}</span>
            </button>

            {/* More Options Menu */}
            <div ref={moreMenuRef} className="relative">
              <button
                type="button"
                aria-expanded={moreMenuOpen}
                aria-haspopup="menu"
                aria-label="Ikhtiyaarro dheeraad ah"
                onClick={() => setMoreMenuOpen((prev) => !prev)}
                className="inline-flex items-center justify-center w-10 h-10 rounded-xl border border-[#D6CEBE] dark:border-[#383531] bg-[#F8F6F1] dark:bg-[#242320] text-[#1C1917] dark:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#2E2C29] transition-colors"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {moreMenuOpen && (
                <div
                  role="menu"
                  aria-label="Ikhtiyaarrada bogga qoraaga"
                  className="absolute right-0 mt-2 w-52 bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-xl shadow-lg py-1.5 z-30 text-left"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleCopyProfileLink()}
                    className="w-full px-3.5 py-2 text-xs text-[#1C1917] dark:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#292724] flex items-center gap-2"
                  >
                    <Link2 className="w-3.5 h-3.5 text-[#14532D] dark:text-[#4ADE80]" />
                    <span>Koobiyee Link-ga Bogga</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setActiveTab('about');
                      setMoreMenuOpen(false);
                    }}
                    className="w-full px-3.5 py-2 text-xs text-[#1C1917] dark:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#292724] flex items-center gap-2"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#78716C] dark:text-[#A8A29E]" />
                    <span>Eeg Macluumaadka (About)</span>
                  </button>
                  {!isOwner && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={followBusy}
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onToggleFollow(writer);
                      }}
                      className="w-full px-3.5 py-2 text-xs text-[#1C1917] dark:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#292724] flex items-center gap-2"
                    >
                      {isFollowing ? (
                        <UserCheck className="w-3.5 h-3.5 text-[#14532D] dark:text-[#4ADE80]" />
                      ) : (
                        <UserPlus className="w-3.5 h-3.5 text-[#14532D] dark:text-[#4ADE80]" />
                      )}
                      <span>{isFollowing ? 'Jooji Raacista (Unfollow)' : 'Raac Qoraagan (Follow)'}</span>
                    </button>
                  )}
                  {canEdit && (
                    <>
                      <div className="my-1 border-t border-[#E5E0D5] dark:border-[#2E2C29]" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          onEditWriter(writer);
                        }}
                        className="w-full px-3.5 py-2 text-xs text-[#1C1917] dark:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#292724] flex items-center gap-2"
                      >
                        <Pencil className="w-3.5 h-3.5 text-[#14532D] dark:text-[#4ADE80]" />
                        <span>Wax ka beddel bogga</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 3-Tab Profile Navigation: Buugag / Qoraallo / Ku saabsan */}
        <div
          role="tablist"
          aria-label="Qaybaha bogga qoraaga"
          className="border-t border-[#E5E0D5] dark:border-[#2E2C29] px-4 sm:px-8 flex items-center justify-center gap-8 sm:gap-14"
        >
          {[
            { id: 'stories' as const, label: `Buugag (${writerBooks.length})` },
            { id: 'posts' as const, label: `Qoraallo (${posts.length})` },
            { id: 'about' as const, label: 'Ku saabsan' },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`relative py-3.5 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'text-[#14532D] dark:text-[#4ADE80] font-semibold'
                    : 'text-[#78716C] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F2EB]'
                }`}
              >
                {tab.label}
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 bottom-0 h-[2px] rounded-full transition-opacity ${
                    active ? 'bg-[#14532D] dark:bg-[#4ADE80] opacity-100' : 'opacity-0'
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Body */}
      <div className="mt-6">
        {activeTab === 'stories' && (
          <div>
            {confirmDeleteBookId && (
              <div className="mb-5 p-4 bg-[#FEF2F2] dark:bg-[#451A1A]/40 border border-[#FECACA] dark:border-[#7F1D1D] rounded-xl flex flex-wrap items-center justify-between gap-4">
                <p className="text-xs sm:text-sm text-[#991B1B] dark:text-[#FCA5A5]">
                  Ma hubtaa inaad tirtirayso buuggan? Tallaabadan dib loogama noqon karo.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={deletingBookId === confirmDeleteBookId}
                    onClick={() => setConfirmDeleteBookId(null)}
                    className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#383531] rounded-lg text-[#1C1917] dark:text-[#F5F2EB]"
                  >
                    Jooji
                  </button>
                  <button
                    type="button"
                    disabled={deletingBookId === confirmDeleteBookId}
                    onClick={() => void handleConfirmDeleteBook(confirmDeleteBookId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#991B1B] text-white rounded-lg hover:bg-[#7F1D1D] disabled:opacity-60"
                  >
                    {deletingBookId === confirmDeleteBookId && (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    )}
                    <span>Haa, Tirtir</span>
                  </button>
                </div>
              </div>
            )}

            {writerBooks.length === 0 ? (
              <div className="bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-xl p-10 text-center">
                <BookOpen className="w-7 h-7 mx-auto mb-2.5 text-[#78716C] dark:text-[#A8A29E]" />
                <p className="font-serif text-lg font-semibold text-[#1C1917] dark:text-[#F5F2EB]">
                  Weli buugag laguma soo gelin boggan
                </p>
                <p className="text-xs sm:text-sm text-[#78716C] dark:text-[#A8A29E] mt-1 max-w-md mx-auto">
                  {canEdit
                    ? `Ku soo dar buuggaaga koowaad bogga "${writer.name}" si akhristayaasha maktabada.so ay u akhriyaan.`
                    : `Buugagga uu soo geliyo ${writer.name} halkan ayay ka soo bixi doonaan markii la daabaco.`}
                </p>
                {canEdit && onOpenUploadBook && (
                  <button
                    type="button"
                    onClick={() => onOpenUploadBook(writer)}
                    className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#14532D] dark:bg-[#15803D] text-white rounded-lg hover:bg-[#0F3F22] dark:hover:bg-[#166534] transition-colors"
                  >
                    <BookPlus className="w-4 h-4" />
                    <span>Soo Geli Buugga Koowaad</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-5">
                {writerBooks.map((book) => {
                  const canManageBook = Boolean(
                    isAdmin || (currentUserId && book.createdBy === currentUserId)
                  );
                  const chapters = estimateBookChapterCount(book);
                  const avgRating =
                    book.ratingCount && book.ratingCount > 0 && typeof book.ratingSum === 'number'
                      ? (book.ratingSum / book.ratingCount).toFixed(1)
                      : '0.0';

                  return (
                    <article
                      key={book.id}
                      className="group bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-sm"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenBook(book)}
                        className="text-left flex-1 flex flex-col w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
                      >
                        <BookCover
                          src={book.coverUrl}
                          title={book.title}
                          author={book.author}
                          category={book.category}
                          size="sm"
                          preferStyledFallback={preferStyledCover}
                        />
                        <div className="p-2.5 sm:p-3 flex-1 flex flex-col justify-between w-full">
                          <div>
                            <div className="flex items-center justify-between gap-1.5 text-[11px] text-[#78716C] dark:text-[#A8A29E] mb-1">
                              <span className="font-medium text-[#14532D] dark:text-[#4ADE80] truncate">
                                {book.category}
                              </span>
                              <span className="inline-flex items-center gap-1 font-mono tabular-nums shrink-0">
                                <Eye className="w-3 h-3" />
                                {formatBookViewCount(book.viewCount)}
                              </span>
                            </div>
                            <h3 className="font-serif text-sm font-semibold text-[#1C1917] dark:text-[#F5F2EB] leading-snug line-clamp-2">
                              {book.title}
                            </h3>
                            <p className="text-[11px] text-[#78716C] dark:text-[#A8A29E] truncate mt-0.5 font-mono tabular-nums">
                              {chapters} cutub · ★ {avgRating}
                            </p>
                          </div>
                          <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-[#14532D] dark:text-[#4ADE80]">
                            <BookOpen className="w-3 h-3" />
                            <span>Akhri hadda</span>
                          </span>
                        </div>
                      </button>

                      {canManageBook && (onEditBook || onDeleteBook) && (
                        <div className="px-2.5 py-2 border-t border-[#EFECE5] dark:border-[#2E2C29] flex items-center justify-between gap-2 bg-[#F8F6F1]/70 dark:bg-[#161514]">
                          {onEditBook ? (
                            <button
                              type="button"
                              onClick={() => onEditBook(book)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1C1917] dark:text-[#F5F2EB] hover:text-[#14532D] dark:hover:text-[#4ADE80]"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Beddel</span>
                            </button>
                          ) : (
                            <span />
                          )}
                          {onDeleteBook && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteBookId(book.id)}
                              aria-label={`Tirtir ${book.title}`}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#78716C] dark:text-[#A8A29E] hover:text-[#991B1B] dark:hover:text-[#FCA5A5]"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Tirtir</span>
                            </button>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'posts' && (
          <div className="max-w-2xl mx-auto space-y-4">
            {canEdit && (
              <form
                onSubmit={handleCreatePost}
                className="bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-xl p-4 space-y-3"
              >
                <label htmlFor="writer-new-post" className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3CD]">
                  Qor ogeysiis ama qoraal cusub oo u gaar ah akhristayaasha {writer.name}
                </label>
                <textarea
                  id="writer-new-post"
                  rows={3}
                  maxLength={BLUEPRINT_LIMITS.writer.postContentMax}
                  value={newPostContent}
                  onChange={(e) => setNewPostContent(e.target.value)}
                  placeholder="Maxaad la wadaagaysaa akhristayaashaada maanta?"
                  className="w-full px-3.5 py-2.5 bg-[#F8F6F1] dark:bg-[#141312] border border-[#D6CEBE] dark:border-[#383531] rounded-lg text-sm text-[#1C1917] dark:text-[#F5F2EB] focus:outline-none focus:ring-2 focus:ring-[#14532D]/30"
                />

                {newPostMediaUrl && (
                  <div className="relative rounded-lg overflow-hidden border border-[#E5E0D5] dark:border-[#2E2C29] bg-[#F8F6F1] dark:bg-[#141312]">
                    <img
                      src={newPostMediaUrl}
                      alt="Horudhaca sawirka qoraalka"
                      className="w-full max-h-64 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setNewPostMediaUrl('')}
                      aria-label="Ka saar sawirka"
                      className="absolute top-2 right-2 p-1.5 rounded-full bg-black/70 text-white hover:bg-black/85 transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <input
                      ref={postFileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleAttachPostImage}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={mediaBusy}
                      onClick={() => postFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D6CEBE] dark:border-[#383531] bg-[#F8F6F1] dark:bg-[#242320] text-[#1C1917] dark:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#2E2C29] disabled:opacity-50 transition-colors"
                    >
                      {mediaBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ImagePlus className="w-3.5 h-3.5 text-[#14532D] dark:text-[#4ADE80]" />
                      )}
                      <span>{newPostMediaUrl ? 'Beddel Sawirka' : 'Ku dar Sawir'}</span>
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={posting || !newPostContent.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#14532D] dark:bg-[#15803D] text-white rounded-lg hover:bg-[#0F3F22] dark:hover:bg-[#166534] disabled:opacity-50 transition-colors"
                  >
                    {posting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    <span>Daabac Qoraalka</span>
                  </button>
                </div>
              </form>
            )}

            {postsLoading ? (
              <div className="py-10 text-center text-xs text-[#78716C] dark:text-[#A8A29E]">
                Soo dejinaya qoraallada...
              </div>
            ) : posts.length === 0 ? (
              <div className="bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-xl p-10 text-center">
                <FileText className="w-7 h-7 mx-auto mb-2.5 text-[#78716C] dark:text-[#A8A29E]" />
                <p className="font-serif text-lg font-semibold text-[#1C1917] dark:text-[#F5F2EB]">
                  Weli wax qoraal ah lama soo dhigin
                </p>
                <p className="text-xs sm:text-sm text-[#78716C] dark:text-[#A8A29E] mt-1">
                  Qoraallada gaagaaban iyo wararka cusub ee {writer.name} halkan ayay ka soo bixi doonaan.
                </p>
              </div>
            ) : (
              posts.map((post) => {
                const isLiked = likedPostIds.includes(post.id);
                const likeCount = Math.max(0, post.likeCount || 0);
                const hasMedia = Boolean(post.mediaUrl && !failedPostMediaIds[post.id]);

                return (
                  <article
                    key={post.id}
                    className="bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-xl p-5"
                  >
                    <div className="flex items-start justify-between gap-3 mb-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full overflow-hidden bg-[#EFECE5] dark:bg-[#292724] flex items-center justify-center shrink-0">
                          {writer.avatarUrl ? (
                            <img src={writer.avatarUrl} alt={writer.name} className="w-full h-full object-cover" />
                          ) : (
                            <span className="font-serif text-xs font-semibold text-[#14532D] dark:text-[#4ADE80]">
                              {writer.name.slice(0, 1).toUpperCase()}
                            </span>
                          )}
                        </div>
                        <div>
                          <div className="flex items-center gap-1">
                            <span className="text-sm font-semibold text-[#1C1917] dark:text-[#F5F2EB]">
                              {post.authorName || writer.name}
                            </span>
                            {writer.verified && (
                              <BadgeCheck className="w-3.5 h-3.5 text-[#D97706] dark:text-[#FBBF24]" />
                            )}
                          </div>
                          <p className="text-[11px] font-mono text-[#78716C] dark:text-[#A8A29E]">
                            {formatPostDate(post.createdAt)}
                          </p>
                        </div>
                      </div>

                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => void handleDeletePost(post.id)}
                          aria-label="Tirtir qoraalka"
                          className="p-1.5 rounded-lg text-[#78716C] hover:text-[#991B1B] hover:bg-[#FEF2F2] dark:hover:bg-[#451A1A]/30 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <p className="text-sm text-[#1C1917] dark:text-[#F5F2EB] leading-relaxed whitespace-pre-line">
                      {post.content}
                    </p>

                    {hasMedia && post.mediaUrl && (
                      <div className="mt-3 rounded-lg overflow-hidden border border-[#E5E0D5] dark:border-[#2E2C29] bg-[#F8F6F1] dark:bg-[#141312]">
                        <img
                          src={post.mediaUrl}
                          alt={`Sawirka qoraalka ${writer.name}`}
                          onError={() =>
                            setFailedPostMediaIds((prev) => ({ ...prev, [post.id]: true }))
                          }
                          className="w-full max-h-80 object-cover"
                        />
                      </div>
                    )}

                    {/* Engagement Bar */}
                    <div className="mt-3.5 pt-3 border-t border-[#EFECE5] dark:border-[#2E2C29] flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          disabled={likeBusyPostId === post.id}
                          onClick={() => void handleToggleLikePost(post)}
                          aria-pressed={isLiked}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono tabular-nums transition-colors ${
                            isLiked
                              ? 'bg-[#9A3412]/10 dark:bg-[#FB923C]/15 text-[#9A3412] dark:text-[#FB923C] font-semibold'
                              : 'text-[#57534E] dark:text-[#A8A29E] hover:bg-[#EFECE5] dark:hover:bg-[#292724]'
                          }`}
                        >
                          <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
                          <span>{likeCount}</span>
                          <span className="font-sans">Jecel</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleSharePost(post)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#292724] transition-colors"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>La Wadaag</span>
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        )}

        {activeTab === 'about' && (
          <div className="max-w-2xl mx-auto space-y-5">
            <div className="bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F5F2EB]">
                  Ku saabsan {writer.name}
                </h2>
                {writer.verified && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#9A3412] dark:text-[#FBBF24]">
                    <BadgeCheck className="w-4 h-4" />
                    <span>Qoraa la hubiyay</span>
                  </span>
                )}
              </div>

              <p className="text-sm text-[#44403C] dark:text-[#D6D3CD] leading-relaxed whitespace-pre-line">
                {writer.about ||
                  writer.bio ||
                  `${writer.name} (@${writer.handle}) waa soo-geliye iyo qoraa buugag ku wadaaga maktabada.so.`}
              </p>

              <div className="pt-4 border-t border-[#E5E0D5] dark:border-[#2E2C29] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <p className="text-[#78716C] dark:text-[#A8A29E]">Handle</p>
                  <p className="font-mono font-medium text-[#1C1917] dark:text-[#F5F2EB] mt-0.5 truncate">
                    @{writer.handle}
                  </p>
                </div>
                <div>
                  <p className="text-[#78716C] dark:text-[#A8A29E]">Ku biiray</p>
                  <p className="font-mono font-medium text-[#1C1917] dark:text-[#F5F2EB] mt-0.5 inline-flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    <span>{formatPostDate(writer.createdAt)}</span>
                  </p>
                </div>
                <div>
                  <p className="text-[#78716C] dark:text-[#A8A29E]">Buugag</p>
                  <p className="font-mono tabular-nums font-medium text-[#1C1917] dark:text-[#F5F2EB] mt-0.5">
                    {writerBooks.length} Buug
                  </p>
                </div>
                <div>
                  <p className="text-[#78716C] dark:text-[#A8A29E]">Wadarta Fiirinta</p>
                  <p className="font-mono tabular-nums font-medium text-[#14532D] dark:text-[#4ADE80] mt-0.5">
                    {totalViews.toLocaleString()} Views
                  </p>
                </div>
              </div>
            </div>

            {/* Published Works List */}
            <div className="bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-xl p-6">
              <div className="flex items-center justify-between gap-2 mb-4">
                <h3 className="font-serif text-lg font-semibold text-[#1C1917] dark:text-[#F5F2EB]">
                  Buugagga La Daabacay ({writerBooks.length})
                </h3>
              </div>

              {writerBooks.length === 0 ? (
                <p className="text-xs sm:text-sm text-[#78716C] dark:text-[#A8A29E]">
                  Weli buugag lama daabicin.
                </p>
              ) : (
                <div className="divide-y divide-[#EFECE5] dark:divide-[#2E2C29]">
                  {writerBooks.map((book) => {
                    const chapters = estimateBookChapterCount(book);
                    const avgRating =
                      book.ratingCount && book.ratingCount > 0 && typeof book.ratingSum === 'number'
                        ? (book.ratingSum / book.ratingCount).toFixed(1)
                        : '0.0';
                    return (
                      <button
                        key={book.id}
                        type="button"
                        onClick={() => onOpenBook(book)}
                        className="w-full py-3 first:pt-0 last:pb-0 flex items-center gap-3.5 text-left group hover:bg-[#F8F6F1]/60 dark:hover:bg-[#242320]/60 px-2 -mx-2 rounded-lg transition-colors"
                      >
                        <div className="w-12 shrink-0 rounded-md overflow-hidden border border-[#E5E0D5] dark:border-[#2E2C29]">
                          <BookCover
                            src={book.coverUrl}
                            title={book.title}
                            author={book.author}
                            category={book.category}
                            size="xs"
                            preferStyledFallback={preferStyledCover}
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-serif text-sm font-semibold text-[#1C1917] dark:text-[#F5F2EB] truncate group-hover:text-[#14532D] dark:group-hover:text-[#4ADE80] transition-colors">
                            {book.title}
                          </p>
                          <p className="text-[11px] text-[#78716C] dark:text-[#A8A29E] font-mono tabular-nums mt-0.5 truncate">
                            {book.category} · {chapters} cutub · ★ {avgRating} ·{' '}
                            {formatBookViewCount(book.viewCount)} fiirin
                          </p>
                        </div>
                        <BookOpen className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80] shrink-0" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
