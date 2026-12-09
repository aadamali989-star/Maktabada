import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { BadgeCheck, Image as ImageIcon, Loader2, Save, Upload, UserCheck, X } from 'lucide-react';
import {
  createWriterAvatarDataUrl,
  createWriterBannerDataUrl,
  createWriterProfile,
  normalizeWriterHandle,
  updateWriterProfile,
} from '../services/writerService';
import { extractErrorMessage } from '../services/libraryService';
import { BLUEPRINT_LIMITS, type WriterProfile } from '../types';

interface WriterEditorModalProps {
  open: boolean;
  writer: WriterProfile | null;
  prefillName?: string;
  prefillAvatarUrl?: string;
  prefillBio?: string;
  adminUid: string;
  isAdmin: boolean;
  existingWriters: WriterProfile[];
  onClose: () => void;
  onSaved: (msg: string, savedWriterId?: string) => void;
}

export function WriterEditorModal({
  open,
  writer,
  prefillName = '',
  prefillAvatarUrl = '',
  prefillBio = '',
  adminUid,
  isAdmin,
  existingWriters,
  onClose,
  onSaved,
}: WriterEditorModalProps) {
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [handleEditedManually, setHandleEditedManually] = useState(false);
  const [bio, setBio] = useState('');
  const [about, setAbout] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [verified, setVerified] = useState(true);
  const [published, setPublished] = useState(true);
  const [ownerUid, setOwnerUid] = useState('');
  const [followingCount, setFollowingCount] = useState(0);
  const [processingImage, setProcessingImage] = useState<'avatar' | 'banner' | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    if (writer) {
      setName(writer.name);
      setHandle(writer.handle);
      setHandleEditedManually(true);
      setBio(writer.bio || '');
      setAbout(writer.about || '');
      setAvatarUrl(writer.avatarUrl || '');
      setBannerUrl(writer.bannerUrl || '');
      setVerified(Boolean(writer.verified));
      setPublished(Boolean(writer.published));
      setOwnerUid(writer.ownerUid || '');
      setFollowingCount(writer.followingCount || 0);
    } else {
      setName(prefillName);
      setHandle(prefillName ? normalizeWriterHandle(prefillName) : '');
      setHandleEditedManually(false);
      setBio(prefillBio);
      setAbout('');
      setAvatarUrl(prefillAvatarUrl);
      setBannerUrl('');
      setVerified(isAdmin);
      setPublished(true);
      setOwnerUid(isAdmin ? '' : adminUid);
      setFollowingCount(0);
    }
    setErrorMsg('');
  }, [open, writer, prefillName, prefillAvatarUrl, prefillBio, isAdmin, adminUid]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleNameChange = (nextName: string) => {
    setName(nextName);
    if (!writer && !handleEditedManually) {
      setHandle(normalizeWriterHandle(nextName));
    }
  };

  const handleImageUpload = async (
    kind: 'avatar' | 'banner',
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    setProcessingImage(kind);
    try {
      const dataUrl =
        kind === 'avatar'
          ? await createWriterAvatarDataUrl(file)
          : await createWriterBannerDataUrl(file);
      if (kind === 'avatar') setAvatarUrl(dataUrl);
      else setBannerUrl(dataUrl);
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    } finally {
      setProcessingImage(null);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSaving(true);
    try {
      const payload = {
        name,
        handle,
        bio,
        about,
        avatarUrl,
        bannerUrl,
        verified,
        ownerUid,
        followingCount,
        published,
      };
      if (writer) {
        await updateWriterProfile(writer.id, payload, { isAdmin, existingWriters });
        onSaved(`Bogga "${name.trim()}" waa la cusboonaysiiyay.`, writer.id);
      } else {
        const newId = await createWriterProfile(adminUid, payload, existingWriters, { isAdmin });
        onSaved(
          isAdmin
            ? `Akoon qoraa cusub "${name.trim()}" waa lagu daray maktabadda!`
            : `Boggaaga Qoraaga "${name.trim()}" waa diyaar — hadda buugag waad soo gelin kartaa!`,
          newId
        );
      }
      onClose();
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="writer-editor-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-xl shadow-2xl">
        <div className="sticky top-0 z-10 px-6 py-4 bg-white/95 dark:bg-[#1C1B19]/95 backdrop-blur-sm border-b border-[#E5E0D5] dark:border-[#2E2C29] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs tracking-widest uppercase text-[#78716C] dark:text-[#A8A29E]">
              Akoonka Soo-gelinta Buugagga · maktabada.so
            </p>
            <h3
              id="writer-editor-title"
              className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F5F2EB] truncate"
            >
              {writer
                ? `Wax Ka Beddel: ${writer.name}`
                : isAdmin
                ? 'Ku Dar Akoon Qoraa / Soo-geliye'
                : 'Samee Boggaaga Qoraa (Creator Account)'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Xir daaqadda qoraaga"
            className="p-2 rounded-lg text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#292724] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#451A1A]/40 border border-[#FECACA] dark:border-[#7F1D1D] text-xs text-[#991B1B] dark:text-[#FCA5A5]"
            >
              {errorMsg}
            </div>
          )}

          {/* Live Banner + Avatar Preview */}
          <div className="rounded-xl overflow-hidden border border-[#E5E0D5] dark:border-[#2E2C29] bg-[#F8F6F1] dark:bg-[#141312]">
            <div className="relative h-28 bg-gradient-to-r from-[#14532D] via-[#1E3A2F] to-[#78350F]">
              {bannerUrl && (
                <img
                  src={bannerUrl}
                  alt="Banner preview"
                  className="w-full h-full object-cover"
                />
              )}
              <label className="absolute right-3 bottom-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-black/65 text-white hover:bg-black/80 cursor-pointer transition-colors">
                {processingImage === 'banner' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>Beddel Banner</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleImageUpload('banner', e)}
                  className="sr-only"
                />
              </label>
            </div>

            <div className="px-5 pb-4 pt-0 flex flex-wrap items-end justify-between gap-4 -mt-9 relative z-10">
              <div className="flex items-end gap-3">
                <div className="w-20 h-20 rounded-full overflow-hidden border-4 border-white dark:border-[#1C1B19] bg-[#EFECE5] dark:bg-[#292724] flex items-center justify-center shrink-0">
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt="Avatar preview"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-serif text-xl font-semibold text-[#14532D] dark:text-[#4ADE80]">
                      {(name.trim() || 'Q').slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="pb-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-serif text-base font-semibold text-[#1C1917] dark:text-[#F5F2EB]">
                      {name.trim() || 'Magaca Qoraaga'}
                    </span>
                    {verified && (
                      <BadgeCheck className="w-4 h-4 text-[#D97706] dark:text-[#FBBF24]" />
                    )}
                  </div>
                  <p className="text-xs font-mono text-[#78716C] dark:text-[#A8A29E]">
                    @{handle || 'handle'}
                  </p>
                </div>
              </div>

              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#1C1B19] border border-[#D6CEBE] dark:border-[#383531] text-[#1C1917] dark:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#292724] cursor-pointer transition-colors">
                {processingImage === 'avatar' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ImageIcon className="w-3.5 h-3.5" />
                )}
                <span>Sawirka Profile</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleImageUpload('avatar', e)}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="writer-name" className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3CD] mb-1.5">
                Magaca Qoraaga *
              </label>
              <input
                id="writer-name"
                type="text"
                required
                maxLength={BLUEPRINT_LIMITS.writer.nameMax}
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="Tusaale: Diib"
                className="w-full px-3.5 py-2.5 bg-[#F8F6F1] dark:bg-[#141312] border border-[#D6CEBE] dark:border-[#383531] rounded-lg text-sm text-[#1C1917] dark:text-[#F5F2EB] focus:outline-none focus:ring-2 focus:ring-[#14532D]/30"
              />
            </div>

            <div>
              <label htmlFor="writer-handle" className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3CD] mb-1.5">
                Handle (@username) *
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-mono text-[#78716C] dark:text-[#A8A29E]">
                  @
                </span>
                <input
                  id="writer-handle"
                  type="text"
                  required
                  maxLength={BLUEPRINT_LIMITS.writer.handleMax}
                  value={handle}
                  onChange={(e) => {
                    setHandleEditedManually(true);
                    setHandle(normalizeWriterHandle(e.target.value));
                  }}
                  placeholder="ukhtiidiib"
                  className="w-full pl-7 pr-3.5 py-2.5 bg-[#F8F6F1] dark:bg-[#141312] border border-[#D6CEBE] dark:border-[#383531] rounded-lg text-sm font-mono text-[#1C1917] dark:text-[#F5F2EB] focus:outline-none focus:ring-2 focus:ring-[#14532D]/30"
                />
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="writer-bio" className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3CD] mb-1.5">
              Hal-ku-dheg / Bio Gaaban
            </label>
            <input
              id="writer-bio"
              type="text"
              maxLength={BLUEPRINT_LIMITS.writer.bioMax}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder='Tusaale: "Sheekoyin ku nool qalbiga kana dhasha qalinka"'
              className="w-full px-3.5 py-2.5 bg-[#F8F6F1] dark:bg-[#141312] border border-[#D6CEBE] dark:border-[#383531] rounded-lg text-sm text-[#1C1917] dark:text-[#F5F2EB] focus:outline-none focus:ring-2 focus:ring-[#14532D]/30"
            />
          </div>

          <div>
            <label htmlFor="writer-about" className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3CD] mb-1.5">
              Faahfaahinta Qoraaga (Tab-ka About)
            </label>
            <textarea
              id="writer-about"
              rows={3}
              maxLength={BLUEPRINT_LIMITS.writer.aboutMax}
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              placeholder="Taariikh kooban oo ku saabsan qoraaga, mowduucyada uu wax ka qoro, iwm..."
              className="w-full px-3.5 py-2.5 bg-[#F8F6F1] dark:bg-[#141312] border border-[#D6CEBE] dark:border-[#383531] rounded-lg text-sm text-[#1C1917] dark:text-[#F5F2EB] focus:outline-none focus:ring-2 focus:ring-[#14532D]/30"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="writer-banner-url" className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3CD] mb-1.5">
                Link Sawirka Banner-ka (Ikhtiyaari)
              </label>
              <input
                id="writer-banner-url"
                type="text"
                value={bannerUrl}
                onChange={(e) => setBannerUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 bg-[#F8F6F1] dark:bg-[#141312] border border-[#D6CEBE] dark:border-[#383531] rounded-lg text-xs text-[#1C1917] dark:text-[#F5F2EB]"
              />
            </div>
            <div>
              <label htmlFor="writer-avatar-url" className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3CD] mb-1.5">
                Link Sawirka Profile-ka (Ikhtiyaari)
              </label>
              <input
                id="writer-avatar-url"
                type="text"
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 bg-[#F8F6F1] dark:bg-[#141312] border border-[#D6CEBE] dark:border-[#383531] rounded-lg text-xs text-[#1C1917] dark:text-[#F5F2EB]"
              />
            </div>
          </div>

          {isAdmin && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E5E0D5] dark:border-[#2E2C29]">
              <div>
                <label htmlFor="writer-owner-uid" className="block text-xs font-medium text-[#44403C] dark:text-[#D6D3CD] mb-1.5">
                  UID-ga Qoraaga (Haddii uu akoon leeyahay)
                </label>
                <div className="relative">
                  <UserCheck className="w-3.5 h-3.5 text-[#78716C] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="writer-owner-uid"
                    type="text"
                    maxLength={128}
                    value={ownerUid}
                    onChange={(e) => setOwnerUid(e.target.value)}
                    placeholder="Firebase User UID (ikhtiyaari)"
                    className="w-full pl-8 pr-3 py-2 bg-[#F8F6F1] dark:bg-[#141312] border border-[#D6CEBE] dark:border-[#383531] rounded-lg text-xs font-mono text-[#1C1917] dark:text-[#F5F2EB]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-4 sm:pt-5">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1C1917] dark:text-[#F5F2EB] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={verified}
                    onChange={(e) => setVerified(e.target.checked)}
                    className="rounded border-[#D6CEBE] text-[#14532D] focus:ring-[#14532D]"
                  />
                  <span>Qoraa La Hubiyay (Verified)</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1C1917] dark:text-[#F5F2EB] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={published}
                    onChange={(e) => setPublished(e.target.checked)}
                    className="rounded border-[#D6CEBE] text-[#14532D] focus:ring-[#14532D]"
                  />
                  <span>Daabacan (Public)</span>
                </label>
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-[#E5E0D5] dark:border-[#2E2C29] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium border border-[#D6CEBE] dark:border-[#383531] text-[#57534E] dark:text-[#D6D3CD] rounded-lg hover:bg-[#EFECE5] dark:hover:bg-[#292724] transition-colors"
            >
              Jooji
            </button>
            <button
              type="submit"
              disabled={saving || processingImage !== null}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-medium bg-[#14532D] dark:bg-[#15803D] text-white rounded-lg hover:bg-[#0F3F22] dark:hover:bg-[#166534] disabled:opacity-60 transition-colors"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>{saving ? 'Kaydinaya...' : writer ? 'Kaydi Isbeddelka' : 'Abuur Qoraaga'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
