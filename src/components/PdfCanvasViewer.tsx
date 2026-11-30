import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Loader2,
  Maximize2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ReaderTheme } from '../types';
import { fetchR2StorageStatus } from '../services/r2StorageService';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfCanvasViewerProps {
  fileUrl: string;
  iframeSrc: string;
  title: string;
  allowDownload: boolean;
  theme: ReaderTheme;
  currentPage: number;
  totalPages: number;
  onTotalPagesChange: (total: number) => void;
  onPageChange: (page: number) => void;
}

async function resolveSameOriginR2FallbackUrl(rawUrl: string): Promise<string | null> {
  if (!rawUrl || rawUrl.startsWith('data:') || rawUrl.startsWith('blob:')) {
    return null;
  }

  if (rawUrl.startsWith('/api/r2-storage/file/')) {
    const clean = rawUrl.split('?')[0];
    return `${clean}?inline=1`;
  }

  try {
    const status = await fetchR2StorageStatus();
    if (status.publicUrl) {
      const cleanBase = status.publicUrl.replace(/\/+$/, '');
      if (rawUrl.startsWith(`${cleanBase}/`)) {
        const keyPart = rawUrl.slice(cleanBase.length + 1).split('?')[0];
        if (keyPart.startsWith('books/') || keyPart.startsWith('covers/')) {
          return `/api/r2-storage/file/${keyPart}?inline=1`;
        }
      }
    }
  } catch {
    // Ignore status lookup error
  }

  try {
    const parsed = new URL(rawUrl, window.location.origin);
    const trimmedPath = parsed.pathname.replace(/^\/+/, '');
    if (
      (parsed.hostname.endsWith('.r2.dev') ||
        parsed.hostname.endsWith('.r2.cloudflarestorage.com')) &&
      (trimmedPath.startsWith('books/') || trimmedPath.startsWith('covers/'))
    ) {
      return `/api/r2-storage/file/${trimmedPath}?inline=1`;
    }
  } catch {
    // Ignore URL parse error
  }

  return null;
}

function normalizeInitialPdfUrl(rawUrl: string): string {
  if (rawUrl.startsWith('/api/r2-storage/file/')) {
    const [base, query = ''] = rawUrl.split('?');
    const params = new URLSearchParams(query);
    if (!params.has('inline')) {
      params.set('inline', '1');
    }
    return `${base}?${params.toString()}`;
  }
  return rawUrl;
}

const MAX_PREFETCH_CACHE_ENTRIES = 5;
const MAX_CACHED_PDF_BYTES = 10 * 1024 * 1024;
const prefetchedPdfBufferCache = new Map<string, Uint8Array>();
const inFlightPdfPrefetches = new Map<string, Promise<Uint8Array | null>>();

function storePrefetchedBuffer(url: string, bytes: Uint8Array): void {
  if (prefetchedPdfBufferCache.size >= MAX_PREFETCH_CACHE_ENTRIES) {
    const oldestKey = prefetchedPdfBufferCache.keys().next().value;
    if (oldestKey) {
      prefetchedPdfBufferCache.delete(oldestKey);
    }
  }
  prefetchedPdfBufferCache.set(url, bytes);
}

export async function prefetchPdfBuffer(rawUrl: string): Promise<Uint8Array | null> {
  if (!rawUrl || rawUrl.startsWith('data:')) return null;
  const targetUrl = normalizeInitialPdfUrl(rawUrl);

  const cached = prefetchedPdfBufferCache.get(targetUrl);
  if (cached) return cached;

  const existing = inFlightPdfPrefetches.get(targetUrl);
  if (existing) return existing;

  const task = (async (): Promise<Uint8Array | null> => {
    try {
      const res = await fetch(targetUrl, { method: 'GET', credentials: 'omit' });
      if (!res.ok) return null;
      const contentLengthHeader = res.headers.get('content-length');
      if (contentLengthHeader && Number(contentLengthHeader) > MAX_CACHED_PDF_BYTES) {
        return null;
      }
      const buffer = await res.arrayBuffer();
      if (buffer.byteLength === 0 || buffer.byteLength > MAX_CACHED_PDF_BYTES) {
        return null;
      }
      const bytes = new Uint8Array(buffer);
      storePrefetchedBuffer(targetUrl, bytes);
      return bytes;
    } catch {
      return null;
    } finally {
      inFlightPdfPrefetches.delete(targetUrl);
    }
  })();

  inFlightPdfPrefetches.set(targetUrl, task);
  return task;
}

interface PdfPageSlotProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  targetWidth: number;
  defaultRatio: number;
  scrollRoot: HTMLDivElement | null;
  isPriority: boolean;
}

function PdfPageSlot({
  pdfDoc,
  pageNumber,
  targetWidth,
  defaultRatio,
  scrollRoot,
  isPriority,
}: PdfPageSlotProps) {
  const slotRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);

  const [isNear, setIsNear] = useState<boolean>(isPriority);
  const [pageRatio, setPageRatio] = useState<number>(defaultRatio);
  const [rendered, setRendered] = useState<boolean>(false);

  useEffect(() => {
    if (isPriority) {
      setIsNear(true);
    }
  }, [isPriority]);

  useEffect(() => {
    const el = slotRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsNear(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setIsNear(entry.isIntersecting);
        }
      },
      {
        root: scrollRoot,
        rootMargin: '550px 0px',
        threshold: 0.01,
      }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollRoot]);

  useEffect(() => {
    if (!isNear) {
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore cancel error
        }
        renderTaskRef.current = null;
      }
      if (canvasRef.current) {
        canvasRef.current.width = 0;
        canvasRef.current.height = 0;
      }
      setRendered(false);
      return;
    }

    let cancelled = false;

    const render = async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled || !canvasRef.current) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const ratio = baseViewport.height / Math.max(1, baseViewport.width);
        setPageRatio(ratio);

        const fitScale = targetWidth / Math.max(1, baseViewport.width);
        const targetCssWidth = Math.max(200, Math.floor(baseViewport.width * fitScale));
        const targetCssHeight = Math.max(200, Math.floor(baseViewport.height * fitScale));
        const outputScale = Math.min(window.devicePixelRatio || 1, 2);

        const renderViewport = page.getViewport({
          scale: fitScale * outputScale,
        });

        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));
        canvas.style.width = `${targetCssWidth}px`;
        canvas.style.height = `${targetCssHeight}px`;

        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // Ignore cancel error
          }
        }

        const task = page.render({
          canvas,
          canvasContext: ctx,
          viewport: renderViewport,
        });
        renderTaskRef.current = task;

        await task.promise;
        if (!cancelled) {
          setRendered(true);
        }
      } catch (err) {
        const errName =
          typeof err === 'object' && err !== null && 'name' in err
            ? String((err as { name?: unknown }).name)
            : '';
        if (errName !== 'RenderingCancelledException' && !cancelled) {
          setRendered(false);
        }
      }
    };

    void render();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore cancel error
        }
      }
    };
  }, [pdfDoc, pageNumber, targetWidth, isNear]);

  const boxWidth = Math.max(200, Math.floor(targetWidth));
  const boxHeight = Math.max(240, Math.floor(boxWidth * pageRatio));

  return (
    <div
      ref={slotRef}
      data-pdf-page={pageNumber}
      style={{ width: `${boxWidth}px`, minHeight: `${boxHeight}px` }}
      className="relative bg-white shadow-sm sm:shadow-md rounded-[2px] overflow-hidden border border-black/10 shrink-0 mx-auto"
    >
      <canvas ref={canvasRef} className="block max-w-none" />
      {!rendered && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/95 text-[#78716C] pointer-events-none">
          <span className="text-[11px] font-mono tabular-nums opacity-70">
            Bogga {pageNumber}
          </span>
        </div>
      )}
    </div>
  );
}

export function PdfCanvasViewer({
  fileUrl,
  iframeSrc,
  title,
  allowDownload,
  theme,
  currentPage,
  totalPages,
  onTotalPagesChange,
  onPageChange,
}: PdfCanvasViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scrollViewportEl, setScrollViewportEl] = useState<HTMLDivElement | null>(null);
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const loadingTaskRef = useRef<pdfjsLib.PDFDocumentLoadingTask | null>(null);
  const onTotalPagesChangeRef = useRef(onTotalPagesChange);
  onTotalPagesChangeRef.current = onTotalPagesChange;
  const onPageChangeRef = useRef(onPageChange);
  onPageChangeRef.current = onPageChange;

  const lastScrollReportedPageRef = useRef<number>(currentPage);
  const initialJumpDoneRef = useRef<boolean>(false);
  const programmaticScrollUntilRef = useRef<number>(0);

  const [pdfReadyDoc, setPdfReadyDoc] = useState<PDFDocumentProxy | null>(null);
  const [defaultPageRatio, setDefaultPageRatio] = useState<number>(1.414);
  const [loadingPdf, setLoadingPdf] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');
  const [useIframeFallback, setUseIframeFallback] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(1);
  const [pageInput, setPageInput] = useState<string>(String(currentPage));
  const [containerWidth, setContainerWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.max(280, window.innerWidth - 8) : 1040
  );

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  // Measure available width for edge-to-edge mobile & spacious desktop pages
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const pad = el.clientWidth >= 640 ? 20 : 6;
      const nextWidth = Math.max(260, Math.floor(el.clientWidth - pad));
      setContainerWidth(nextWidth);
    };

    updateWidth();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateWidth);
      return () => window.removeEventListener('resize', updateWidth);
    }

    const observer = new ResizeObserver(() => {
      updateWidth();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Load PDF document immediately via prefetched bytes or Range-streamed primary URL
  useEffect(() => {
    let cancelled = false;
    initialJumpDoneRef.current = false;

    const destroyCurrentDoc = async () => {
      if (pdfDocRef.current) {
        try {
          await pdfDocRef.current.cleanup();
        } catch {
          // Ignore cleanup error
        }
        pdfDocRef.current = null;
      }
      if (loadingTaskRef.current) {
        try {
          await loadingTaskRef.current.destroy();
        } catch {
          // Ignore destroy error
        }
        loadingTaskRef.current = null;
      }
    };

    const tryLoadTask = async (
      source:
        | { data: Uint8Array }
        | { url: string; withCredentials: false; rangeChunkSize: number; disableAutoFetch: boolean }
    ): Promise<boolean> => {
      const task = pdfjsLib.getDocument(source);
      loadingTaskRef.current = task;
      try {
        const doc = await task.promise;
        if (cancelled) {
          await task.destroy().catch(() => {});
          return true;
        }
        // Inspect page 1 dimensions immediately for accurate aspect placeholders
        try {
          const p1 = await doc.getPage(1);
          if (!cancelled) {
            const vp = p1.getViewport({ scale: 1 });
            setDefaultPageRatio(vp.height / Math.max(1, vp.width));
          }
        } catch {
          // Fallback to A4 aspect ratio
        }

        if (cancelled) {
          await task.destroy().catch(() => {});
          return true;
        }

        pdfDocRef.current = doc;
        setPdfReadyDoc(doc);
        setLoadingPdf(false);
        onTotalPagesChangeRef.current(doc.numPages);
        return true;
      } catch (err) {
        if (loadingTaskRef.current === task) {
          loadingTaskRef.current = null;
        }
        await task.destroy().catch(() => {});
        throw err;
      }
    };

    const loadDocument = async () => {
      await destroyCurrentDoc();
      if (cancelled) return;

      setPdfReadyDoc(null);
      setLoadingPdf(true);
      setLoadError('');
      setUseIframeFallback(false);

      const primaryUrl = normalizeInitialPdfUrl(fileUrl);
      const cachedBytes = prefetchedPdfBufferCache.get(primaryUrl);
      let lastErr: unknown = null;

      if (cachedBytes) {
        try {
          await tryLoadTask({ data: cachedBytes.slice() });
          return;
        } catch (err) {
          lastErr = err;
        }
      }

      try {
        await tryLoadTask({
          url: primaryUrl,
          withCredentials: false,
          rangeChunkSize: 131072,
          disableAutoFetch: true,
        });
        return;
      } catch (err) {
        lastErr = err;
      }

      if (!cancelled) {
        const sameOriginFallback = await resolveSameOriginR2FallbackUrl(fileUrl);
        if (sameOriginFallback && sameOriginFallback !== primaryUrl && !cancelled) {
          try {
            await tryLoadTask({
              url: sameOriginFallback,
              withCredentials: false,
              rangeChunkSize: 131072,
              disableAutoFetch: true,
            });
            return;
          } catch (err) {
            lastErr = err;
          }
        }
      }

      if (!cancelled) {
        setLoadingPdf(false);
        const msg =
          lastErr instanceof Error && lastErr.message
            ? lastErr.message
            : 'Faylka PDF-ka si toos ah looma soo rogi karin.';
        setLoadError(msg);
        setUseIframeFallback(true);
      }
    };

    void loadDocument();

    return () => {
      cancelled = true;
      void destroyCurrentDoc();
    };
  }, [fileUrl]);

  const scrollToPage = useCallback(
    (targetPage: number, behavior: ScrollBehavior = 'smooth') => {
      if (!scrollViewportEl) return;
      const el = scrollViewportEl.querySelector<HTMLElement>(
        `[data-pdf-page="${targetPage}"]`
      );
      if (!el) return;
      programmaticScrollUntilRef.current = Date.now() + (behavior === 'smooth' ? 500 : 120);
      el.scrollIntoView({ block: 'start', behavior });
    },
    [scrollViewportEl]
  );

  // Jump once to saved reading page after PDF loads
  useEffect(() => {
    if (!pdfReadyDoc || !scrollViewportEl || initialJumpDoneRef.current) return;
    initialJumpDoneRef.current = true;
    const target = Math.max(1, Math.min(pdfReadyDoc.numPages, currentPage));
    if (target > 1) {
      window.requestAnimationFrame(() => {
        scrollToPage(target, 'auto');
      });
    }
  }, [pdfReadyDoc, scrollViewportEl, currentPage, scrollToPage]);

  // If currentPage was changed by external UI (buttons / page input), scroll smoothly to it
  useEffect(() => {
    if (!pdfReadyDoc || !scrollViewportEl || !initialJumpDoneRef.current) return;
    if (lastScrollReportedPageRef.current === currentPage) return;
    scrollToPage(currentPage, 'smooth');
  }, [currentPage, pdfReadyDoc, scrollViewportEl, scrollToPage]);

  // Detect active page smoothly as the user scrolls vertically up/down
  useEffect(() => {
    if (!scrollViewportEl || !pdfReadyDoc) return;

    let rafId: number | null = null;

    const detectVisiblePage = () => {
      rafId = null;
      if (Date.now() < programmaticScrollUntilRef.current) return;

      const viewportRect = scrollViewportEl.getBoundingClientRect();
      const targetLineY = viewportRect.top + Math.min(180, viewportRect.height * 0.32);
      const slots = scrollViewportEl.querySelectorAll<HTMLElement>('[data-pdf-page]');

      let bestPage = lastScrollReportedPageRef.current || 1;
      let bestDist = Infinity;

      for (const slot of slots) {
        const rect = slot.getBoundingClientRect();
        if (rect.bottom < viewportRect.top || rect.top > viewportRect.bottom) {
          continue;
        }
        if (rect.top <= targetLineY && rect.bottom >= targetLineY) {
          bestPage = Number(slot.dataset.pdfPage) || bestPage;
          bestDist = 0;
          break;
        }
        const dist = Math.abs(rect.top - targetLineY);
        if (dist < bestDist) {
          bestDist = dist;
          bestPage = Number(slot.dataset.pdfPage) || bestPage;
        }
      }

      if (bestPage >= 1 && bestPage <= pdfReadyDoc.numPages && bestPage !== lastScrollReportedPageRef.current) {
        lastScrollReportedPageRef.current = bestPage;
        onPageChangeRef.current(bestPage);
      }
    };

    const handleScroll = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(detectVisiblePage);
      }
    };

    scrollViewportEl.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      scrollViewportEl.removeEventListener('scroll', handleScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [scrollViewportEl, pdfReadyDoc]);

  // Keyboard navigation
  useEffect(() => {
    if (!pdfReadyDoc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        if (currentPage < totalPages) {
          e.preventDefault();
          const next = currentPage + 1;
          lastScrollReportedPageRef.current = -1;
          onPageChange(next);
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        if (currentPage > 1) {
          e.preventDefault();
          const prev = currentPage - 1;
          lastScrollReportedPageRef.current = -1;
          onPageChange(prev);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pdfReadyDoc, currentPage, totalPages, onPageChange]);

  const pageNumbers = useMemo(() => {
    if (!pdfReadyDoc) return [];
    return Array.from({ length: pdfReadyDoc.numPages }, (_, i) => i + 1);
  }, [pdfReadyDoc]);

  const maxDisplayWidth = Math.min(containerWidth, 1280);
  const targetPageWidth = Math.max(260, Math.floor(maxDisplayWidth * zoom));

  const surfaceBg =
    theme === 'dark'
      ? 'bg-[#111110]'
      : theme === 'sepia'
      ? 'bg-[#EAE0CB]'
      : 'bg-[#F3F0E9]';

  const barStyle =
    theme === 'dark'
      ? 'bg-[#1C1B19] border-[#2E2C29] text-[#E7E5E4]'
      : theme === 'sepia'
      ? 'bg-[#E5D7BC] border-[#D9C8A9] text-[#3B2F23]'
      : 'bg-[#FFFFFF] border-[#E5E0D5] text-[#1C1917]';

  if (useIframeFallback) {
    return (
      <div className={`flex-1 flex flex-col min-h-0 ${surfaceBg}`}>
        <div className={`px-3 py-2 border-b text-xs flex flex-wrap items-center justify-between gap-2 ${barStyle}`}>
          <span className="flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span>
              {loadError
                ? 'Faylka waxaa lagu furay qaabka caadiga ah (embed).'
                : 'Qaabka caadiga ah'}
            </span>
          </span>
          {allowDownload && iframeSrc && (
            <a
              href={fileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#14532D] text-white font-medium hover:bg-[#0F3F22] transition-colors whitespace-nowrap"
            >
              Ku fur Daaqad Cusub
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
        <iframe
          src={iframeSrc}
          title={title}
          className={`w-full flex-1 border-0 min-h-[75vh] ${
            theme === 'dark' ? 'bg-[#1F1E1C]' : 'bg-white'
          }`}
        />
      </div>
    );
  }

  const jumpToPage = (raw: number) => {
    if (!Number.isFinite(raw)) return;
    const clamped = Math.max(1, Math.min(totalPages, Math.round(raw)));
    lastScrollReportedPageRef.current = -1;
    onPageChange(clamped);
    scrollToPage(clamped, 'smooth');
  };

  return (
    <div ref={containerRef} className={`flex-1 flex flex-col min-h-0 ${surfaceBg}`}>
      {/* Slim Single Control Bar: Zoom + Page Jump */}
      <div
        className={`px-2.5 sm:px-4 py-1.5 border-b flex items-center justify-between gap-2 text-xs shrink-0 ${barStyle}`}
      >
        <div className="flex items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}
            aria-label="Yaree PDF-ka"
            className="p-1.5 rounded-md border border-current/20 hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono tabular-nums min-w-[40px] text-center text-[11px] sm:text-xs">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.15).toFixed(2))))}
            aria-label="Weynee PDF-ka"
            className="p-1.5 rounded-md border border-current/20 hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          {zoom !== 1 && (
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-current/20 hover:bg-black/5 dark:hover:bg-white/10 transition-colors ml-0.5"
            >
              <Maximize2 className="w-3 h-3" />
              <span className="hidden sm:inline">Buuxa</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 font-mono tabular-nums">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => jumpToPage(currentPage - 1)}
            aria-label="Bogga hore"
            className="p-1.5 rounded-md border border-current/20 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40 transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <div className="flex items-center gap-1 text-[11px] sm:text-xs">
            <input
              type="number"
              min={1}
              max={totalPages}
              value={pageInput}
              onChange={(e) => {
                setPageInput(e.target.value);
                const val = Number(e.target.value);
                if (val >= 1 && val <= totalPages) {
                  jumpToPage(val);
                }
              }}
              aria-label="Bogga hadda"
              className="w-10 sm:w-11 text-center bg-transparent border-b border-current/40 focus:border-current focus:outline-none py-0.5"
            />
            <span className="opacity-70">/ {totalPages}</span>
          </div>
          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => jumpToPage(currentPage + 1)}
            aria-label="Bogga xiga"
            className="p-1.5 rounded-md border border-current/20 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40 transition-colors"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Continuous Scrollable PDF Viewport */}
      <div
        ref={setScrollViewportEl}
        className="flex-1 min-h-0 overflow-auto p-1 sm:p-3 flex flex-col items-center gap-2 sm:gap-3"
        onContextMenu={!allowDownload ? (e) => e.preventDefault() : undefined}
      >
        {loadingPdf ? (
          <div className="w-full max-w-[960px] aspect-[3/4] bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] shadow-md rounded-sm flex flex-col items-center justify-center p-6 text-center">
            <Loader2 className="w-7 h-7 animate-spin text-[#14532D] dark:text-[#4ADE80] mb-3" />
            <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F2EB]">
              Bogga 1aad waa la furayaa...
            </p>
            <div className="mt-6 w-3/4 space-y-2.5 opacity-35">
              <div className="h-2.5 bg-[#D6CEBE] dark:bg-[#383531] rounded animate-pulse" />
              <div className="h-2.5 bg-[#D6CEBE] dark:bg-[#383531] rounded w-5/6 animate-pulse" />
              <div className="h-2.5 bg-[#D6CEBE] dark:bg-[#383531] rounded w-4/6 animate-pulse" />
            </div>
          </div>
        ) : (
          pdfReadyDoc &&
          pageNumbers.map((pageNum) => (
            <PdfPageSlot
              key={pageNum}
              pdfDoc={pdfReadyDoc}
              pageNumber={pageNum}
              targetWidth={targetPageWidth}
              defaultRatio={defaultPageRatio}
              scrollRoot={scrollViewportEl}
              isPriority={Math.abs(pageNum - currentPage) <= 1}
            />
          ))
        )}
      </div>
    </div>
  );
}
