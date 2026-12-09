import { useEffect } from 'react';
import { BookPlus, X } from 'lucide-react';
import type { WriterProfile } from '../types';
import { AdminUploadPanel } from './AdminUploadPanel';

interface UserUploadModalProps {
  open: boolean;
  userId: string;
  writer: WriterProfile | null;
  fallbackAuthorName: string;
  existingCategories: string[];
  onClose: () => void;
  onUploaded: () => void;
}

export function UserUploadModal({
  open,
  userId,
  writer,
  fallbackAuthorName,
  existingCategories,
  onClose,
  onUploaded,
}: UserUploadModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open || !userId) return null;

  const creatorName = writer?.name || fallbackAuthorName || 'Qoraa';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-upload-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl max-h-[92vh] overflow-y-auto bg-[#F8F6F1] dark:bg-[#141312] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-2xl shadow-2xl">
        <div className="sticky top-0 z-20 px-5 sm:px-7 py-4 bg-white/95 dark:bg-[#1C1B19]/95 backdrop-blur-sm border-b border-[#E5E0D5] dark:border-[#2E2C29] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#14532D]/10 dark:bg-[#22C55E]/15 text-[#14532D] dark:text-[#4ADE80] flex items-center justify-center shrink-0">
              <BookPlus className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-mono tracking-wide text-[#78716C] dark:text-[#A8A29E] truncate">
                {writer ? `Boggaaga: ${creatorName} (@${writer.handle})` : `Akoonka: ${creatorName}`}
              </p>
              <h2
                id="user-upload-modal-title"
                className="font-serif text-lg sm:text-xl font-semibold text-[#1C1917] dark:text-[#F5F2EB] truncate"
              >
                Soo Geli Buug Cusub
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Xir daaqadda soo gelinta buugga"
            className="p-2 rounded-lg text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#292724] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-6">
          <AdminUploadPanel
            embedded
            isCreatorMode
            adminUid={userId}
            defaultAuthor={creatorName}
            defaultWriterId={writer?.id}
            existingCategories={existingCategories}
            onPublished={onUploaded}
          />
        </div>
      </div>
    </div>
  );
}
