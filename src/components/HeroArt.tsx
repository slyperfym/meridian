export function HeroArt() {
  return (
    <svg
      className="pointer-events-none absolute -right-32 -top-28 hidden h-[520px] w-[520px] sm:block"
      viewBox="0 0 520 520"
      fill="none"
      aria-hidden="true"
    >
      {[240, 190, 140, 90].map((r) => (
        <circle key={r} cx="260" cy="260" r={r} stroke="white" strokeOpacity="0.06" strokeWidth="1.5" />
      ))}
      <ellipse cx="260" cy="260" rx="90" ry="240" stroke="white" strokeOpacity="0.07" strokeWidth="1.5" />
      <ellipse cx="260" cy="260" rx="160" ry="240" stroke="white" strokeOpacity="0.05" strokeWidth="1.5" />
      <path d="M20 260h480" stroke="white" strokeOpacity="0.08" strokeWidth="1.5" />
    </svg>
  )
}
