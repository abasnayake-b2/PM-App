import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';

export interface MultiSelectOption {
  id: string;
  name: string;
}

interface CheckboxMultiSelectProps {
  label: string;
  options: MultiSelectOption[];
  selectedIds: string[];
  onChange: (selectedIds: string[]) => void;
  placeholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  hideLabel?: boolean;
  compact?: boolean;
  valueClassName?: string;
  className?: string;
}

export function CheckboxMultiSelect({
  label,
  options,
  selectedIds,
  onChange,
  placeholder = 'Select…',
  emptyMessage = 'No options available',
  disabled = false,
  hideLabel = false,
  compact = false,
  valueClassName = '',
  className = '',
}: CheckboxMultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 0,
  });
  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const placeMenu = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    setMenuStyle({ top: rect.bottom + 4, left: rect.left, width: rect.width });
  };

  useEffect(() => {
    if (!open) return;
    placeMenu();
    const reposition = () => placeMenu();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (containerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const toggle = (id: string) => {
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((value) => value !== id));
      return;
    }
    onChange([...selectedIds, id]);
  };

  const selectedNames = options
    .filter((option) => selectedIds.includes(option.id))
    .map((option) => option.name);

  const display = selectedNames.length === 0 ? placeholder : selectedNames.join(', ');

  return (
    <div ref={containerRef} className={`relative text-sm ${className}`}>
      {!hideLabel && <span className="text-text2">{label}</span>}
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        className={`${hideLabel ? '' : 'mt-1 '}${compact ? 'px-2 py-1 text-xs' : 'px-3 py-2 text-sm'} flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-bg3 text-left disabled:opacity-50`}
        title={selectedNames.length > 0 ? selectedNames.join(', ') : undefined}
      >
        <span className={`truncate ${selectedNames.length === 0 ? 'text-text2' : valueClassName}`}>{display}</span>
        <ChevronDown size={compact ? 14 : 16} className="shrink-0 text-text2" />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            style={{ position: 'fixed', top: menuStyle.top, left: menuStyle.left, width: menuStyle.width, zIndex: 50 }}
            className="max-h-72 overflow-auto rounded-lg border border-border bg-bg2 p-2 shadow-lg"
          >
          <div className="mb-2 flex items-center justify-between gap-2 border-b border-border px-2 pb-2">
            <span className="text-xs font-medium uppercase tracking-wide text-text2">{label}</span>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => onChange([])}
                className="text-xs text-accent hover:underline"
              >
                Clear
              </button>
            )}
          </div>
          {options.length === 0 ? (
            <p className="px-2 py-1.5 text-xs text-text2">{emptyMessage}</p>
          ) : (
            options.map((option) => (
              <label
                key={option.id}
                className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-bg3"
              >
                <input
                  type="checkbox"
                  checked={selectedIds.includes(option.id)}
                  onChange={() => toggle(option.id)}
                />
                <span className="truncate">{option.name}</span>
              </label>
            ))
          )}
        </div>,
          document.body,
        )}
    </div>
  );
}
