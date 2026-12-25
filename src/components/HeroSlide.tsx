/** A small picture of what Snapt makes, for students who have nothing saved yet. */
export default function HeroSlide() {
  return (
    <div className="hero-slide" aria-hidden="true">
      <strong>Cell division</strong>
      <p>
        <mark>Mitosis</mark>: one cell becomes two
      </p>
      <svg viewBox="0 0 60 40">
        <path d="M54 34C34 35 14 26 9 7" pathLength="1" />
        <path d="M2 16 8 5l11 7" pathLength="1" />
      </svg>
      <span>Two identical copies!</span>
    </div>
  );
}
