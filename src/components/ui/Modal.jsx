import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

// Stack of open modals so Escape only closes the top-most one.
const stack = [];

/**
 * Accessible modal dialog. Closes on Escape and backdrop click.
 *   <Modal title="…" onClose={…} footer={<buttons/>} size="sm|md|lg">…</Modal>
 * Wrap body + footer in a <form> by passing `as="form"` and `onSubmit`.
 */
export default function Modal({ title, onClose, children, footer, size = 'md', as = 'div', onSubmit }) {
  const ref = useRef(null);

  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const token = {};
    stack.push(token);
    const onKey = (e) => {
      if (e.key === 'Escape' && stack[stack.length - 1] === token) {
        e.stopPropagation();
        closeRef.current?.();
      }
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Focus the first input (or the dialog) for keyboard users.
    const first = ref.current?.querySelector('input:not([type=hidden]), select, textarea');
    (first || ref.current)?.focus();
    return () => {
      stack.splice(stack.indexOf(token), 1);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const Body = as;
  const bodyProps = as === 'form'
    ? { onSubmit: (e) => { e.preventDefault(); onSubmit?.(e); }, noValidate: true, style: { display: 'contents' } }
    : { style: { display: 'contents' } };

  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) closeRef.current?.(); }}>
      <div
        className={`modal${size === 'lg' ? ' modal-lg' : size === 'sm' ? ' modal-sm' : ''}`}
        role="dialog" aria-modal="true" aria-label={title} ref={ref} tabIndex={-1}
      >
        <div className="modal-header">
          <div className="modal-title">{title}</div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">×</button>
        </div>
        <Body {...bodyProps}>
          <div className="modal-body">{children}</div>
          {footer && <div className="modal-footer">{footer}</div>}
        </Body>
      </div>
    </div>,
    document.body
  );
}
