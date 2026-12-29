export function Hero({ title, stats, eyebrow, artwork }) {
  return (
    <div className={artwork ? "hero itemHero" : "hero"}>
      <div>
        {eyebrow && <div className="heroEyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        <div className="stats">
          {stats.map(([Icon, value, label]) => (
            <span key={label}>
              <Icon />
              <strong>{value.toLocaleString("en-US")}</strong> {label}
            </span>
          ))}
        </div>
      </div>
      {artwork || <img src="/bricks.webp" alt="" />}
    </div>
  );
}
