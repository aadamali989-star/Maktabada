import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BellRing,
  BookOpen,
  Eye,
  EyeOff,
  Megaphone,
  Send,
  Trash2,
} from 'lucide-react';
import {
  createAdminAnnouncement,
  deleteAdminAnnouncement,
  formatAnnouncementTimestamp,
  toggleAdminAnnouncementActive,
} from '../services/announcementService';
import { extractErrorMessage } from '../services/libraryService';
import {
  BLUEPRINT_LIMITS,
  type AdminAnnouncement,
  type AnnouncementPriority,
  type Book,
} from '../types';

interface AdminNotificationsPanelProps {
  adminUid: string;
  adminName: string;
  books: Book[];
  announcements: AdminAnnouncement[];
  totalUsersCount: number;
  onlineUsersCount: number;
  onOpenBook: (book: Book) => void;
  onNotify: (msg: string) => void;
}

export function AdminNotificationsPanel({
  adminUid,
  adminName,
  books,
  announcements,
  totalUsersCount,
  onlineUsersCount,
  onOpenBook,
  onNotify,
}: AdminNotificationsPanelProps) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [priority, setPriority] = useState<AnnouncementPriority>('normal');
  const [bookId, setBookId] = useState('');
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const publishedBooks = books.filter((b) => b.published);
  const booksById = new Map(books.map((b) => [b.id, b]));
  const activeCount = announcements.filter((a) => a.active).length;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();
    if (!trimmedTitle) {
      setFormError('Fadlan geli cinwaanka ogeysiiska.');
      return;
    }
    if (!trimmedBody) {
      setFormError('Fadlan qor farriinta aad u dirayso akhristayaasha.');
      return;
    }

    setSending(true);
    try {
      await createAdminAnnouncement({
        adminUid,
        authorName: adminName || 'Maamulka maktabada.so',
        title: trimmedTitle,
        body: trimmedBody,
        priority,
        bookId,
      });
      setTitle('');
      setBody('');
      setPriority('normal');
      setBookId('');
      onNotify(
        'Ogeysiiska waa la diray! Akhristayaasha online-ka ah isla markiiba way arkayaan, kuwa offline-kana marka ay soo laabtaan.'
      );
    } catch (err) {
      const msg = extractErrorMessage(err);
      setFormError(msg);
      onNotify(`Ogeysiiska lama diri karin: ${msg}`);
    } finally {
      setSending(false);
    }
  };

  const handleToggleActive = async (item: AdminAnnouncement) => {
    setBusyId(item.id);
    try {
      const nextActive = !item.active;
      await toggleAdminAnnouncementActive(item.id, nextActive);
      onNotify(
        nextActive
          ? 'Ogeysiiska dib ayaa loogu muujiyay akhristayaasha.'
          : 'Ogeysiiska waa laga qariyay akhristayaasha.'
      );
    } catch (err) {
      onNotify(`Xaaladda ogeysiiska lama beddeli karin: ${extractErrorMessage(err)}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    try {
      await deleteAdminAnnouncement(id);
      setConfirmDeleteId(null);
      onNotify('Ogeysiiska waa la tirtiray.');
    } catch (err) {
      onNotify(`Ogeysiiska lama tirtiri karin: ${extractErrorMessage(err)}`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Compose Broadcast Form */}
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-5 bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#EFECE5] dark:border-[#2E2C29]">
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F5F2EB]">
              U Dir Ogeysiis Dhammaan Akhristayaasha
            </h2>
            <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-1 font-mono tabular-nums">
              {totalUsersCount} diiwaangashan · {onlineUsersCount} online hadda · +{Math.max(0, totalUsersCount - onlineUsersCount)} offline
            </p>
          </div>
          <Megaphone className="w-5 h-5 text-[#14532D] dark:text-[#4ADE80] shrink-0 mt-0.5" />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <label
              htmlFor="admin-announcement-title"
              className="font-medium text-[#1C1917] dark:text-[#F5F2EB]"
            >
              Cinwaanka Ogeysiiska
            </label>
            <span className="font-mono tabular-nums text-[11px] text-[#78716C] dark:text-[#A8A29E]">
              {title.length}/{BLUEPRINT_LIMITS.announcement.titleMax}
            </span>
          </div>
          <input
            id="admin-announcement-title"
            type="text"
            required
            maxLength={BLUEPRINT_LIMITS.announcement.titleMax}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Tusaale: Buug cusub oo taariikh ah ayaa soo baxay"
            className="w-full px-3.5 py-2.5 bg-[#F8F6F1] dark:bg-[#242320] border border-[#D6CEBE] dark:border-[#383531] rounded-lg text-sm text-[#1C1917] dark:text-[#F5F2EB] placeholder:text-[#A8A29E] dark:placeholder:text-[#78716C] focus:outline-none focus:ring-2 focus:ring-[#14532D]/30 focus:border-[#14532D]"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <label
              htmlFor="admin-announcement-body"
              className="font-medium text-[#1C1917] dark:text-[#F5F2EB]"
            >
              Farriinta
            </label>
            <span className="font-mono tabular-nums text-[11px] text-[#78716C] dark:text-[#A8A29E]">
              {body.length}/{BLUEPRINT_LIMITS.announcement.bodyMax}
            </span>
          </div>
          <textarea
            id="admin-announcement-body"
            rows={4}
            required
            maxLength={BLUEPRINT_LIMITS.announcement.bodyMax}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Qor farriinta buuxda ee u soo bixi doonta akhristayaasha gudaha iyo dibadda app-ka..."
            className="w-full px-3.5 py-2.5 bg-[#F8F6F1] dark:bg-[#242320] border border-[#D6CEBE] dark:border-[#383531] rounded-lg text-sm text-[#1C1917] dark:text-[#F5F2EB] placeholder:text-[#A8A29E] dark:placeholder:text-[#78716C] focus:outline-none focus:ring-2 focus:ring-[#14532D]/30 focus:border-[#14532D] resize-y"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#1C1917] dark:text-[#F5F2EB]">
              Heerka Ogeysiiska
            </span>
            <div
              role="group"
              aria-label="Heerka muhiimadda ogeysiiska"
              className="grid grid-cols-2 gap-1 p-1 bg-[#EFECE5] dark:bg-[#242320] border border-[#E5E0D5] dark:border-[#383531] rounded-lg"
            >
              <button
                type="button"
                aria-pressed={priority === 'normal'}
                onClick={() => setPriority('normal')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  priority === 'normal'
                    ? 'bg-white dark:bg-[#2E2C29] text-[#1C1917] dark:text-[#F5F2EB] shadow-sm'
                    : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F2EB]'
                }`}
              >
                Caadi
              </button>
              <button
                type="button"
                aria-pressed={priority === 'important'}
                onClick={() => setPriority('important')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  priority === 'important'
                    ? 'bg-[#9A3412] text-white shadow-sm'
                    : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F2EB]'
                }`}
              >
                Muhiim
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="admin-announcement-book"
              className="block text-xs font-medium text-[#1C1917] dark:text-[#F5F2EB]"
            >
              Ku Xir Buug (Ikhtiyaari)
            </label>
            <select
              id="admin-announcement-book"
              value={bookId}
              onChange={(e) => setBookId(e.target.value)}
              className="w-full px-3 py-2 bg-[#F8F6F1] dark:bg-[#242320] border border-[#D6CEBE] dark:border-[#383531] rounded-lg text-xs text-[#1C1917] dark:text-[#F5F2EB] focus:outline-none focus:ring-2 focus:ring-[#14532D]/30 focus:border-[#14532D]"
            >
              <option value="">Buug kuma xirna</option>
              {publishedBooks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        <p className="text-[11px] leading-relaxed text-[#57534E] dark:text-[#A8A29E] bg-[#F8F6F1] dark:bg-[#242320] border border-[#E5E0D5] dark:border-[#383531] rounded-lg px-3 py-2.5">
          Farriintan waxay isla markiiba u soo baxaysaa akhristayaasha <strong>online</strong>-ka ah (gudaha app-ka iyo ogeysiiska taleefanka/browser-ka haddii ay oggolaadeen), waxayna si toos ah ugu kaydsamaysaa kuwa <strong>offline</strong>-ka ah si ay ugu soo baxdo marka ay soo laabtaan ama app-ka furaan.
        </p>

        {formError && (
          <p role="alert" className="text-xs text-[#991B1B] dark:text-[#FCA5A5]">
            {formError}
          </p>
        )}

        <button
          type="submit"
          disabled={sending}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-[#14532D] dark:bg-[#15803D] text-white rounded-xl hover:bg-[#0F3F22] dark:hover:bg-[#166534] transition-colors disabled:opacity-60"
        >
          <Send className="w-4 h-4 shrink-0" />
          <span>{sending ? 'Diraya ogeysiiska...' : 'Dir Ogeysiiska Hadda'}</span>
        </button>
      </form>

      {/* Sent Announcements History */}
      <div className="lg:col-span-7 bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EFECE5] dark:border-[#2E2C29] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-serif text-lg font-semibold text-[#1C1917] dark:text-[#F5F2EB]">
              Ogeysiisyada La Diray
            </h3>
            <p className="text-xs text-[#78716C] dark:text-[#A8A29E] font-mono tabular-nums mt-0.5">
              {announcements.length} wadar · {activeCount} muuqda · {announcements.length - activeCount} qarsoon
            </p>
          </div>
          <BellRing className="w-4 h-4 text-[#78716C] dark:text-[#A8A29E]" />
        </div>

        {announcements.length === 0 ? (
          <div className="p-10 text-center">
            <Megaphone className="w-7 h-7 mx-auto mb-2 text-[#78716C] dark:text-[#A8A29E]" />
            <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F2EB]">
              Weli ogeysiis lama dirin.
            </p>
            <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-1">
              Isticmaal foomka dhinaca si aad farriin ugu dirto dhammaan isticmaalayaasha maktabadda.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#EFECE5] dark:divide-[#2E2C29]">
            {announcements.map((item) => {
              const linkedBook = item.bookId ? booksById.get(item.bookId) : undefined;
              const isBusy = busyId === item.id;
              const confirming = confirmDeleteId === item.id;

              return (
                <li
                  key={item.id}
                  className={`p-4 sm:p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4 ${
                    !item.active ? 'opacity-65 bg-[#F8F6F1]/60 dark:bg-[#171614]/60' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#78716C] dark:text-[#A8A29E]">
                      {item.priority === 'important' && (
                        <>
                          <span className="inline-flex items-center gap-1 font-semibold text-[#9A3412] dark:text-[#FB923C]">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Muhiim
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span className="font-medium text-[#1C1917] dark:text-[#F5F2EB]">
                        {item.authorName}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatAnnouncementTimestamp(item.createdAt)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          item.active
                            ? 'text-[#14532D] dark:text-[#4ADE80] font-medium'
                            : 'text-[#78716C] dark:text-[#A8A29E]'
                        }
                      >
                        {item.active ? 'Muuqda' : 'Qarsoon'}
                      </span>
                    </div>

                    <h4 className="font-serif text-base font-semibold text-[#1C1917] dark:text-[#F5F2EB] leading-snug">
                      {item.title}
                    </h4>

                    <p className="text-sm text-[#44403C] dark:text-[#D6D3CD] leading-relaxed whitespace-pre-wrap">
                      {item.body}
                    </p>

                    {linkedBook && (
                      <button
                        type="button"
                        onClick={() => onOpenBook(linkedBook)}
                        className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-[#14532D] dark:text-[#4ADE80] hover:underline"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>Buugga ku xiran: {linkedBook.title}</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleActive(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-[#D6CEBE] dark:border-[#383531] text-[#1C1917] dark:text-[#F5F2EB] rounded-lg hover:bg-[#EFECE5] dark:hover:bg-[#292724] transition-colors disabled:opacity-50 whitespace-nowrap"
                    >
                      {item.active ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Qari</span>
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5 text-[#14532D] dark:text-[#4ADE80]" />
                          <span>Muuji</span>
                        </>
                      )}
                    </button>

                    {confirming ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(item.id)}
                          className="px-2.5 py-1.5 text-xs font-medium bg-[#991B1B] text-white rounded-lg hover:bg-[#7F1D1D]"
                        >
                          Tirtir
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1.5 text-xs text-[#57534E] dark:text-[#A8A29E]"
                        >
                          Jooji
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        aria-label="Tirtir ogeysiiska"
                        title="Tirtir ogeysiiska"
                        className="p-1.5 rounded-lg text-[#78716C] dark:text-[#A8A29E] hover:text-[#991B1B] dark:hover:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#451A1A]/30 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
