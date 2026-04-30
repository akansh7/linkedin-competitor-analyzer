export default function Header({ title, subtitle, action }) {
  return (
    <header
      className="px-8 py-5 flex items-center justify-between"
      style={{ background: '#fff', borderBottom: '1px solid #fae3d4' }}
    >
      <div>
        <h1 className="font-serif text-xl font-semibold" style={{ color: '#1a1a18' }}>
          {title}
        </h1>
        {subtitle && (
          <p className="text-sm mt-0.5" style={{ color: '#b1ada1' }}>{subtitle}</p>
        )}
      </div>
      {action && <div>{action}</div>}
    </header>
  );
}
