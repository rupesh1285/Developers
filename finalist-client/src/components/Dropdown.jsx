import { useEffect, useRef, useState } from 'react';

// Single-choice menu. `options` is a list of [value, label] pairs.
export default function Dropdown({ label, value, options, onChange, small = false }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (e) => { if (!rootRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  const choose = (next) => {
    onChange(next);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape' && open) {
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    if (!open) return setOpen(true);
    const items = [...rootRef.current.querySelectorAll('.v2-dropdown-item')];
    const step = e.key === 'ArrowDown' ? 1 : -1;
    const current = items.indexOf(document.activeElement);
    items[current === -1 && step === -1 ? items.length - 1 : (current + step + items.length) % items.length].focus();
  };

  const closeOnBlur = (e) => {
    if (e.relatedTarget && !rootRef.current.contains(e.relatedTarget)) setOpen(false);
  };

  return (
    <div ref={rootRef} className={`v2-select ${open ? 'active' : ''} ${small ? 'small' : ''}`} onKeyDown={handleKeyDown} onBlur={closeOnBlur}>
      <button ref={triggerRef} type="button" className={`v2-pill ${open ? 'active' : ''}`}
        aria-haspopup="menu" aria-expanded={open} aria-label={`${label}: ${options.find(([v]) => v === value)?.[1] ?? value}`}
        onClick={() => setOpen(!open)}>
        <span className="v2-pill-text">{options.find(([v]) => v === value)?.[1] ?? value}</span>
        <i className="ri-arrow-down-s-line v2-pill-icon" aria-hidden="true"></i>
      </button>
      <div className="v2-dropdown" role="menu" aria-label={label}>
        {options.map(([v, text]) => (
          <button key={v} type="button" role="menuitemradio" aria-checked={v === value}
            className={`v2-dropdown-item ${v === value ? 'selected' : ''}`} onClick={() => choose(v)}>{text}</button>
        ))}
      </div>
    </div>
  );
}
