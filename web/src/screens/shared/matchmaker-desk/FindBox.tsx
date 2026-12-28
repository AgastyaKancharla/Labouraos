/** A small search box that filters what is right under it. × or Esc clears. */
export function FindBox({ label, placeholder = label, value, onChange }: { label: string; placeholder?: string; value: string; onChange: (v: string) => void }) {
  return (
    <span className="md-find">
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="6.5" cy="6.5" r="4.5" />
        <path d="M10 10l4.5 4.5" />
      </svg>
      <input type="search" aria-label={label} placeholder={placeholder} title={placeholder} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') onChange(''); }} />
      {value && <button type="button" aria-label={`Clear: ${label}`} onClick={() => onChange('')}>×</button>}
    </span>
  );
}
