import { Link, useLocation, useNavigate } from 'react-router-dom';
import { FileText, Settings, Zap, LogOut, User } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

const NAV = [
  { to: '/posts', icon: FileText, label: 'Post Engagements' },
  { to: '/intelligence', icon: Zap, label: 'Competitors' },
  { to: '/settings', icon: Settings, label: 'Settings' },
];

export default function Sidebar() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { profile, signOut } = useAuth();

  const handleSignOut = async () => {
    await signOut();
    navigate('/login');
  };

  const displayName = profile
    ? `${profile.first_name} ${profile.last_name}`.trim() || profile.email
    : '';

  return (
    <aside
      className="flex flex-col h-screen sticky top-0 w-60 border-r"
      style={{ background: '#fff', borderColor: '#fae3d4' }}
    >
      {/* Brand */}
      <div className="px-6 py-6" style={{ borderBottom: '1px solid #fae3d4' }}>
        <div className="flex items-center gap-2.5">
          <img src="/logo.png" alt="Agentyug" className="w-8 h-8 rounded-lg flex-shrink-0" />
          <div>
            <p className="font-serif text-sm font-semibold leading-tight" style={{ color: '#1a1a18' }}>LinkedIn</p>
            <p className="text-xs leading-tight" style={{ color: '#b1ada1' }}>Competitor Analyzer</p>
          </div>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 p-3 space-y-0.5">
        {NAV.map(({ to, icon: Icon, label }) => {
          const active = pathname === to;
          return (
            <Link key={to} to={to}
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all"
              style={{ background: active ? '#c15f3c' : 'transparent', color: active ? '#fff' : '#1a1a18' }}
              onMouseEnter={(e) => { if (!active) e.currentTarget.style.background = '#fdf3ee'; }}
              onMouseLeave={(e) => { if (!active) e.currentTarget.style.background = 'transparent'; }}>
              <Icon size={16} strokeWidth={active ? 2.5 : 1.75} />
              {label}
            </Link>
          );
        })}
      </nav>

      {/* User + Sign out */}
      <div className="px-4 py-4 space-y-2" style={{ borderTop: '1px solid #fae3d4' }}>
        {displayName && (
          <div className="flex items-center gap-2.5 px-2 py-1.5">
            <div className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0"
              style={{ background: '#fdf3ee', border: '1px solid #fae3d4' }}>
              <User size={13} style={{ color: '#c15f3c' }} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium truncate" style={{ color: '#1a1a18' }}>{displayName}</p>
              {profile?.email && (
                <p className="text-xs truncate" style={{ color: '#b1ada1' }}>{profile.email}</p>
              )}
            </div>
          </div>
        )}
        <button onClick={handleSignOut}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-all"
          style={{ color: '#b1ada1' }}
          onMouseEnter={(e) => { e.currentTarget.style.background = '#fdf3ee'; e.currentTarget.style.color = '#c15f3c'; }}
          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = '#b1ada1'; }}>
          <LogOut size={14} /> Sign out
        </button>
      </div>
    </aside>
  );
}
