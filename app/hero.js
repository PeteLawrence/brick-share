export function Hero({ title, stats }) {
  return (
    <div className="hero">
      <div>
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
      <img src="/bricks.webp" alt="" />
    </div>
  );
}
