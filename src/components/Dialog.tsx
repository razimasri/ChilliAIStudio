import { ReactNode, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

/** Shared focus, scroll and dismissal behavior for app dialogs. */
export function Dialog({
  children,
  titleId,
  onClose,
  className = '',
  fullScreen = false,
}: {
  children: ReactNode;
  titleId: string;
  onClose?: () => void;
  className?: string;
  /** Mobile camera workspaces need all available iframe/phone viewport space. */
  fullScreen?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.current?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close.current?.();
      }
      if (event.key !== 'Tab') return;
      const controls = [
        ...(panel.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]',
        ) || []),
      ].filter((el) => el.getClientRects().length);
      const first = controls[0],
        last = controls[controls.length - 1];
      if (!first) {
        event.preventDefault();
        panel.current?.focus();
        return;
      }
      if (!controls.includes(document.activeElement as HTMLElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (
        event.shiftKey &&
        (document.activeElement === first ||
          document.activeElement === panel.current)
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last ||
          document.activeElement === panel.current)
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', keydown);
    return () => {
      document.removeEventListener('keydown', keydown);
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <div
      className={`fixed inset-0 z-50 bg-black/80 backdrop-blur-sm overflow-y-auto overscroll-contain ${fullScreen ? 'p-0 sm:p-6' : 'p-3 sm:p-6'} flex`}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`${fullScreen ? 'm-0 h-[100dvh] max-h-[100dvh] rounded-none border-0 sm:m-auto sm:h-[min(92dvh,58rem)] sm:max-h-[92dvh] sm:rounded-2xl sm:border' : 'm-auto rounded-2xl border'} w-full bg-[#240c10] border-[#571622] shadow-2xl outline-none ${className}`}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
