/** Cash beside a name: the small twin of the wallet `BankCard` draws. */
export function CashIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" aria-hidden focusable="false" className="flex-shrink-0">
      <rect x="6" y="4" width="20" height="12" rx="2" fill="var(--wallet-note)" stroke="var(--wallet-note-edge)" />
      <rect x="2" y="9" width="30" height="21" rx="5" fill="var(--wallet)" />
      <path d="M32 15.5h-7a4.5 4.5 0 0 0 0 9h7Z" fill="var(--wallet-strap)" />
      <circle cx="25.5" cy="20" r="2" fill="var(--wallet-clasp)" />
    </svg>
  );
}
