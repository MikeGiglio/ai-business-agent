/**
 * Marchio di NovaDesk disegnato per il prodotto: il piano di una scrivania visto di lato (la "desk")
 * con una stella a quattro punte sopra (la "nova"). Colore d'accento, nessun gradiente.
 */
export function BrandMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <rect width="24" height="24" rx="6" fill="var(--chart-1)" />
      <path d="M5 15.5h14v1.75H5z" fill="#fff" />
      <path d="M7 17.25h1.6V20H7zM15.4 17.25H17V20h-1.6z" fill="#fff" />
      <path d="M12 4.2l1.05 3.25L16.3 8.5l-3.25 1.05L12 12.8l-1.05-3.25L7.7 8.5l3.25-1.05z" fill="#fff" />
    </svg>
  );
}
