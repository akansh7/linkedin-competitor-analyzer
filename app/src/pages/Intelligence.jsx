import { useState, useEffect } from 'react';
import Sidebar from '../components/Sidebar';
import Header from '../components/Header';
import PostURLFinder from '../components/PostURLFinder';
import { competitorsApi, trackedPostsApi, engagementsApi, urlToPostId, runEngagementScraper, runPostScrape } from '../services/api';
import {
  AlertCircle, Plus, Trash2, ExternalLink, Building2, User,
  CheckSquare, Square, Loader2, Bookmark, BookmarkX, X,
  Video, FileText, Image, AlignLeft, Archive,
} from 'lucide-react';

const INTERVALS = { daily: 86_400_000, weekly: 604_800_000, biweekly: 1_209_600_000 };

const TYPE_COLORS = {
  video:    { Icon: Video,     bg: '#fdf3ee', color: '#d07550', label: 'Video' },
  document: { Icon: FileText,  bg: '#fae3d4', color: '#c15f3c', label: 'Doc' },
  image:    { Icon: Image,     bg: '#fae3d4', color: '#8f4428', label: 'Image' },
  text:     { Icon: AlignLeft, bg: '#f4f3ee', color: '#b1ada1', label: 'Text' },
};

async function syncEngagementsForPosts(posts) {
  if (!posts.length) return;
  const urls = posts.map((p) => p.url);
  const urlToIdMap = Object.fromEntries(posts.map((p) => [p.url, urlToPostId(p.url)]));
  const rows = await runEngagementScraper(urls, urlToIdMap);
  const postIds = posts.map((p) => urlToPostId(p.url));
  await engagementsApi.mergeForPosts(rows, postIds);
}

function TypeBadge({ type }) {
  const isCompany = type === 'company';
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full flex-shrink-0"
      style={isCompany ? { background: '#fae3d4', color: '#a8512f' } : { background: '#f4f3ee', color: '#b1ada1' }}>
      {isCompany ? <Building2 size={10} /> : <User size={10} />}
      {isCompany ? 'Company' : 'Person'}
    </span>
  );
}

function initials(name) {
  return (name || '?').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
}

function PostSelectionModal({ competitor, posts, onConfirm, onCancel }) {
  const [selected, setSelected] = useState(() => new Set(posts.map((p) => p.url)));
  const [syncing,  setSyncing]  = useState(false);

  const allSelected = selected.size === posts.length;
  const toggleAll   = () => setSelected(allSelected ? new Set() : new Set(posts.map((p) => p.url)));
  const toggle      = (url) => setSelected((prev) => { const n = new Set(prev); n.has(url) ? n.delete(url) : n.add(url); return n; });

  const handleConfirm = async () => {
    setSyncing(true);
    await onConfirm([...selected], posts.filter((p) => !selected.has(p.url)).map((p) => p.url));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(26,26,24,0.5)', backdropFilter: 'blur(4px)' }}>
      <div className="w-full max-w-lg rounded-2xl overflow-hidden shadow-2xl"
        style={{ background: '#fff', border: '1px solid #fae3d4', maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}>
        <div className="flex items-start justify-between px-6 pt-6 pb-4" style={{ borderBottom: '1px solid #fae3d4' }}>
          <div>
            <p className="font-serif font-semibold text-base" style={{ color: '#1a1a18' }}>Select posts to track</p>
            <p className="text-xs mt-1" style={{ color: '#b1ada1' }}>
              Choose which posts from <strong style={{ color: '#1a1a18' }}>{competitor.name}</strong> to monitor.
              New posts will auto-track going forward.
            </p>
          </div>
          <button onClick={onCancel} className="p-1.5 rounded-lg ml-4 flex-shrink-0" style={{ color: '#b1ada1' }}
            onMouseEnter={(e) => e.currentTarget.style.background = '#f4f3ee'}
            onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}>
            <X size={16} />
          </button>
        </div>

        <div className="flex items-center gap-3 px-6 py-3 cursor-pointer select-none"
          style={{ background: '#fdf3ee', borderBottom: '1px solid #fae3d4' }} onClick={toggleAll}>
          {allSelected
            ? <CheckSquare size={15} style={{ color: '#c15f3c', flexShrink: 0 }} />
            : <Square size={15} style={{ color: '#b1ada1', flexShrink: 0 }} />}
          <span className="text-xs font-medium" style={{ color: '#1a1a18' }}>
            {allSelected ? 'Deselect all' : 'Select all'} · {posts.length} post{posts.length !== 1 ? 's' : ''} found
          </span>
        </div>

        <div className="overflow-y-auto flex-1">
          {posts.map((p, i) => {
            const isSelected = selected.has(p.url);
            const meta = TYPE_COLORS[p.type] ?? TYPE_COLORS.text;
            return (
              <div key={p.url}
                className="flex items-start gap-3 px-6 py-4 cursor-pointer"
                style={{ borderBottom: i < posts.length - 1 ? '1px solid #fdf3ee' : 'none', background: isSelected ? '#fdf3ee' : 'transparent' }}
                onClick={() => toggle(p.url)}
                onMouseEnter={(e) => { if (!isSelected) e.currentTarget.style.background = '#fdf3ee'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = isSelected ? '#fdf3ee' : 'transparent'; }}>
                {isSelected
                  ? <CheckSquare size={14} style={{ color: '#c15f3c', flexShrink: 0, marginTop: 2 }} />
                  : <Square size={14} style={{ color: '#b1ada1', flexShrink: 0, marginTop: 2 }} />}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium flex-shrink-0"
                      style={{ background: meta.bg, color: meta.color }}>
                      <meta.Icon size={9} /> {meta.label}
                    </span>
                    <span className="text-sm font-medium truncate" style={{ color: '#1a1a18' }}>{p.author || '—'}</span>
                  </div>
                  <a href={p.url} target="_blank" rel="noopener noreferrer"
                    className="text-xs truncate block hover:underline" style={{ color: '#c15f3c' }}
                    onClick={(e) => e.stopPropagation()}>
                    {p.url.replace('https://', '')}
                  </a>
                  {p.text && <p className="text-xs mt-1 line-clamp-2" style={{ color: '#b1ada1' }}>{p.text}</p>}
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 px-6 py-4"
          style={{ borderTop: '1px solid #fae3d4', background: '#fdf3ee' }}>
          <p className="text-xs" style={{ color: '#b1ada1' }}>{selected.size} of {posts.length} selected</p>
          <div className="flex gap-2">
            <button onClick={onCancel} disabled={syncing}
              className="px-4 py-2 rounded-xl text-sm font-medium"
              style={{ background: '#fff', color: '#b1ada1', border: '1px solid #fae3d4' }}
              onMouseEnter={(e) => e.currentTarget.style.background = '#f4f3ee'}
              onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}>
              Skip for now
            </button>
            <button onClick={handleConfirm} disabled={syncing || selected.size === 0}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold"
              style={{
                background: syncing || selected.size === 0 ? '#fae3d4' : '#c15f3c',
                color:      syncing || selected.size === 0 ? '#b1ada1' : '#fff',
                cursor:     syncing || selected.size === 0 ? 'not-allowed' : 'pointer',
              }}
              onMouseEnter={(e) => { if (!syncing && selected.size > 0) e.currentTarget.style.background = '#a8512f'; }}
              onMouseLeave={(e) => { if (!syncing && selected.size > 0) e.currentTarget.style.background = '#c15f3c'; }}>
              {syncing
                ? <><Loader2 size={14} className="animate-spin" /> Syncing…</>
                : `Track ${selected.size} post${selected.size !== 1 ? 's' : ''} →`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Intelligence() {
  const [competitors,         setCompetitors]         = useState([]);
  const [archivedCompetitors, setArchivedCompetitors] = useState([]);
  const [competitorTab,       setCompetitorTab]       = useState('active');
  const [checkedIds,          setCheckedIds]          = useState(new Set());
  const [trackedPosts,        setTrackedPosts]        = useState([]);
  const [loading,             setLoading]             = useState(true);

  const [url,  setUrl]  = useState('');
  const [name, setName] = useState('');
  const [urlFocused,  setUrlFocused]  = useState(false);
  const [syncingId,   setSyncingId]   = useState(null);
  const [syncError,   setSyncError]   = useState('');
  const [postFilter,  setPostFilter]  = useState('active');
  const [modal,       setModal]       = useState(null);
  const [hasToken,    setHasToken]    = useState(false);
  const [autoRun,     setAutoRun]     = useState(false);
  const [archiveConfirm,          setArchiveConfirm]          = useState(null); // { id, name }
  const [archiving,               setArchiving]               = useState(false);
  const [deleteCompetitorConfirm, setDeleteCompetitorConfirm] = useState(null); // { id, name }
  const [deletePostConfirm,       setDeletePostConfirm]       = useState(null); // { url, id }
  const [deleting,                setDeleting]                = useState(false);

  // Archived competitors bulk selection
  const [archivedCheckedIds,      setArchivedCheckedIds]      = useState(new Set());
  const [bulkDeleteArchivedConfirm, setBulkDeleteArchivedConfirm] = useState(false);

  // Post tracking bulk selection
  const [checkedPostUrls,         setCheckedPostUrls]         = useState(new Set());
  const [bulkDeletePostsConfirm,  setBulkDeletePostsConfirm]  = useState(false);

  // Active competitors bulk archive
  const [bulkArchiveConfirm,      setBulkArchiveConfirm]      = useState(false);

  useEffect(() => {
    import('../services/api').then(({ settingsApi }) => settingsApi.hasApiKey().then(setHasToken));
    try {
      const s = JSON.parse(localStorage.getItem('li_schedule'));
      if (s && INTERVALS[s.frequency] && Date.now() - (s.lastRun ?? 0) >= INTERVALS[s.frequency]) setAutoRun(true);
    } catch { /* ignore */ }

    Promise.all([competitorsApi.list(), competitorsApi.listArchived(), trackedPostsApi.list()])
      .then(([comps, archived, posts]) => {
        setCompetitors(comps);
        setArchivedCompetitors(archived);
        setCheckedIds(new Set(comps.map((c) => c.id)));
        setTrackedPosts(posts);
      }).finally(() => setLoading(false));
  }, []);

  useEffect(() => { setCheckedPostUrls(new Set()); }, [postFilter]);

  const refreshAll = async () => {
    const [comps, archived, posts] = await Promise.all([
      competitorsApi.list(), competitorsApi.listArchived(), trackedPostsApi.list(),
    ]);
    setCompetitors(comps);
    setArchivedCompetitors(archived);
    setTrackedPosts(posts);
  };

  const refreshTrackedPosts = async () => {
    setTrackedPosts(await trackedPostsApi.list());
  };

  const addProfile = async (e) => {
    e.preventDefault();
    if (!url.trim()) return;
    const item = await competitorsApi.add(url.trim(), name.trim() || url.trim());
    setCompetitors(await competitorsApi.list());
    setCheckedIds((prev) => new Set([...prev, item.id]));
    setUrl(''); setName('');

    if (!hasToken) return;

    setSyncingId(item.id); setSyncError('');
    try {
      const posts = await runPostScrape(item.url);
      if (posts.length === 0) {
        await competitorsApi.setInitialized(item.id);
        setCompetitors(await competitorsApi.list());
        return;
      }
      setModal({ competitor: item, posts });
    } catch (err) {
      setSyncError(`Auto-sync failed for ${item.name}: ${err.message}`);
    } finally {
      setSyncingId(null);
    }
  };

  const handleModalConfirm = async (selectedUrls) => {
    const token = localStorage.getItem('apify_token');
    const selectedPosts = modal.posts.filter((p) => selectedUrls.includes(p.url));
    await trackedPostsApi.merge(selectedPosts, modal.competitor.id);
    await competitorsApi.setInitialized(modal.competitor.id);
    await refreshAll();
    setModal(null);

    if (selectedPosts.length > 0) {
      await syncEngagementsForPosts(selectedPosts);
    }
  };

  const handleModalCancel = async () => {
    if (modal) {
      await competitorsApi.setInitialized(modal.competitor.id);
      setCompetitors(await competitorsApi.list());
      setModal(null);
    }
  };

  const handleScrapeDone = async (newPostUrls) => {
    await refreshTrackedPosts();
    if (!newPostUrls.length) return;
    const allPosts = await trackedPostsApi.list();
    const newPosts = allPosts.filter((p) => newPostUrls.includes(p.url));
    await syncEngagementsForPosts(newPosts);
  };

  const handleArchiveWithPosts = async () => {
    if (!archiveConfirm) return;
    setArchiving(true);
    try {
      const posts = await trackedPostsApi.getByCompetitor(archiveConfirm.id);
      await trackedPostsApi.archiveByCompetitor(archiveConfirm.id);
      if (posts.length) await engagementsApi.deleteByPostIds(posts.map((p) => p.id));
      await competitorsApi.archive(archiveConfirm.id);
      setCheckedIds((prev) => { const n = new Set(prev); n.delete(archiveConfirm.id); return n; });
      await refreshAll();
    } finally {
      setArchiving(false);
      setArchiveConfirm(null);
    }
  };

  const handleArchiveOnly = async () => {
    if (!archiveConfirm) return;
    setArchiving(true);
    try {
      await competitorsApi.archive(archiveConfirm.id);
      setCheckedIds((prev) => { const n = new Set(prev); n.delete(archiveConfirm.id); return n; });
      setCompetitors(await competitorsApi.list());
    } finally {
      setArchiving(false);
      setArchiveConfirm(null);
    }
  };

  const handleDeleteCompetitor = async () => {
    if (!deleteCompetitorConfirm) return;
    setDeleting(true);
    try {
      const allPosts = await trackedPostsApi.getAllByCompetitor(deleteCompetitorConfirm.id);
      if (allPosts.length) await engagementsApi.deleteByPostIds(allPosts.map((p) => p.id));
      await trackedPostsApi.deleteByCompetitor(deleteCompetitorConfirm.id);
      await competitorsApi.delete(deleteCompetitorConfirm.id);
      await refreshAll();
    } finally {
      setDeleting(false);
      setDeleteCompetitorConfirm(null);
    }
  };

  const handleDeletePost = async () => {
    if (!deletePostConfirm) return;
    setDeleting(true);
    try {
      if (deletePostConfirm.id) await engagementsApi.deleteByPostIds([deletePostConfirm.id]);
      await trackedPostsApi.remove(deletePostConfirm.url);
      await refreshAll();
    } finally {
      setDeleting(false);
      setDeletePostConfirm(null);
    }
  };

  const handleBulkArchive = async () => {
    setArchiving(true);
    try {
      for (const id of checkedIds) {
        const posts = await trackedPostsApi.getByCompetitor(id);
        await trackedPostsApi.archiveByCompetitor(id);
        if (posts.length) await engagementsApi.deleteByPostIds(posts.map((p) => p.id));
        await competitorsApi.archive(id);
      }
      setCheckedIds(new Set());
      await refreshAll();
    } finally {
      setArchiving(false);
      setBulkArchiveConfirm(false);
    }
  };

  const handleBulkDeleteArchived = async () => {
    setDeleting(true);
    try {
      for (const id of archivedCheckedIds) {
        const allPosts = await trackedPostsApi.getAllByCompetitor(id);
        if (allPosts.length) await engagementsApi.deleteByPostIds(allPosts.map((p) => p.id));
        await trackedPostsApi.deleteByCompetitor(id);
        await competitorsApi.delete(id);
      }
      setArchivedCheckedIds(new Set());
      await refreshAll();
    } finally {
      setDeleting(false);
      setBulkDeleteArchivedConfirm(false);
    }
  };

  const handleBulkDeletePosts = async () => {
    setDeleting(true);
    try {
      const postIds = displayedPosts
        .filter((p) => checkedPostUrls.has(p.url))
        .map((p) => p.id)
        .filter(Boolean);
      if (postIds.length) await engagementsApi.deleteByPostIds(postIds);
      for (const url of checkedPostUrls) {
        await trackedPostsApi.remove(url);
      }
      setCheckedPostUrls(new Set());
      await refreshAll();
    } finally {
      setDeleting(false);
      setBulkDeletePostsConfirm(false);
    }
  };

  const toggleCheck = (id) =>
    setCheckedIds((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const allChecked = competitors.length > 0 && checkedIds.size === competitors.length;
  const toggleAll  = () => setCheckedIds(allChecked ? new Set() : new Set(competitors.map((c) => c.id)));

  const allArchivedChecked = archivedCompetitors.length > 0 && archivedCheckedIds.size === archivedCompetitors.length;
  const toggleArchivedCheck = (id) =>
    setArchivedCheckedIds((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAllArchived = () =>
    setArchivedCheckedIds(allArchivedChecked ? new Set() : new Set(archivedCompetitors.map((c) => c.id)));

  const togglePostTracked = async (url, currentlyTracked) => {
    await trackedPostsApi.setTracked(url, !currentlyTracked);
    await refreshTrackedPosts();
  };

  const targetUrls     = competitors.filter((c) => checkedIds.has(c.id)).map((c) => c.url);
  const activePosts    = trackedPosts.filter((p) => p.tracked !== false);
  const archivedPosts  = trackedPosts.filter((p) => p.tracked === false);
  const displayedPosts = postFilter === 'active' ? activePosts : postFilter === 'archived' ? archivedPosts : trackedPosts;

  const allPostsChecked = displayedPosts.length > 0 && displayedPosts.every((p) => checkedPostUrls.has(p.url));
  const togglePostCheck = (url) =>
    setCheckedPostUrls((prev) => { const n = new Set(prev); n.has(url) ? n.delete(url) : n.add(url); return n; });
  const toggleAllPosts = () =>
    setCheckedPostUrls(allPostsChecked ? new Set() : new Set(displayedPosts.map((p) => p.url)));

  const inputStyle = (focused) => ({
    background: '#f4f3ee', border: `1px solid ${focused ? '#c15f3c' : '#fae3d4'}`,
    borderRadius: '10px', padding: '9px 14px', fontSize: '14px',
    color: '#1a1a18', outline: 'none', width: '100%', transition: 'border-color 0.15s', fontFamily: 'inherit',
  });

  return (
    <div className="flex h-screen" style={{ background: '#f4f3ee' }}>
      <Sidebar />
      <div className="flex-1 flex flex-col overflow-hidden">
        <Header title="Competitor Management" subtitle="Track competitor profiles and monitor their post engagements" />
        <main className="flex-1 overflow-y-auto p-8">
          <div className="max-w-4xl mx-auto space-y-5">

            {!hasToken && (
              <div className="flex items-center gap-3 px-5 py-4 rounded-xl text-sm"
                style={{ background: '#fdf3ee', border: '1px solid #f5c4a4', color: '#8f4428' }}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                Save your Apify token in{' '}
                <a href="/settings" className="font-semibold underline" style={{ color: '#c15f3c' }}>Settings</a> first.
              </div>
            )}

            {syncError && (
              <div className="flex items-center gap-3 px-5 py-3 rounded-xl text-sm"
                style={{ background: '#fdf3ee', border: '1px solid #f5c4a4', color: '#8f4428' }}>
                <AlertCircle size={15} style={{ flexShrink: 0 }} />{syncError}
              </div>
            )}

            {/* ── SECTION A: Tracked Profiles ── */}
            <div className="rounded-xl overflow-hidden" style={{ background: '#fff', border: '1px solid #fae3d4' }}>
              <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: '1px solid #fae3d4' }}>
                <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: '#fdf3ee' }}>
                  <User size={15} style={{ color: '#c15f3c' }} />
                </div>
                <div className="flex-1">
                  <p className="font-serif font-semibold text-sm" style={{ color: '#1a1a18' }}>Tracked Profiles</p>
                  <p className="text-xs" style={{ color: '#b1ada1' }}>
                    {loading ? 'Loading…' : competitorTab === 'active'
                      ? (competitors.length === 0
                          ? "Add competitors — you'll choose which posts to track on first add"
                          : `${checkedIds.size} of ${competitors.length} selected for post scraping`)
                      : `${archivedCompetitors.length} archived competitor${archivedCompetitors.length !== 1 ? 's' : ''}`}
                  </p>
                </div>
                {competitorTab === 'active' && checkedIds.size > 0 && (
                  <button
                    onClick={() => setBulkArchiveConfirm(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium flex-shrink-0"
                    style={{ background: '#fdf3ee', color: '#c15f3c', border: '1px solid #fae3d4' }}
                    onMouseEnter={(e) => e.currentTarget.style.background = '#fae3d4'}
                    onMouseLeave={(e) => e.currentTarget.style.background = '#fdf3ee'}
                  >
                    <Archive size={12} /> Archive {checkedIds.size} selected
                  </button>
                )}
                {competitorTab === 'archived' && archivedCheckedIds.size > 0 && (
                  <button
                    onClick={() => setBulkDeleteArchivedConfirm(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium flex-shrink-0"
                    style={{ background: '#fee2e2', color: '#ef4444', border: '1px solid #fca5a5' }}
                    onMouseEnter={(e) => e.currentTarget.style.background = '#fecaca'}
                    onMouseLeave={(e) => e.currentTarget.style.background = '#fee2e2'}
                  >
                    <Trash2 size={12} /> Delete {archivedCheckedIds.size} selected
                  </button>
                )}
                <div className="flex items-center gap-1 p-1 rounded-xl" style={{ background: '#f4f3ee', border: '1px solid #fae3d4' }}>
                  {[['active', 'Active'], ['archived', 'Archived']].map(([val, label]) => (
                    <button key={val} onClick={() => setCompetitorTab(val)}
                      className="px-3 py-1 rounded-lg text-xs font-medium"
                      style={{ background: competitorTab === val ? '#c15f3c' : 'transparent', color: competitorTab === val ? '#fff' : '#b1ada1' }}>
                      {label}{val === 'archived' && archivedCompetitors.length > 0 ? ` (${archivedCompetitors.length})` : ''}
                    </button>
                  ))}
                </div>
              </div>

              {competitorTab === 'active' ? (
                <div className="p-6 space-y-4">
                  <form onSubmit={addProfile} className="flex gap-2 flex-wrap">
                    <input type="url" value={url} onChange={(e) => setUrl(e.target.value)}
                      onFocus={() => setUrlFocused(true)} onBlur={() => setUrlFocused(false)}
                      placeholder="https://linkedin.com/in/username  or  /company/name"
                      style={{ ...inputStyle(urlFocused), flex: '1', minWidth: '220px' }} required />
                    <input type="text" value={name} onChange={(e) => setName(e.target.value)}
                      placeholder="Display name (optional)" style={{ ...inputStyle(false), width: '180px' }} />
                    <button type="submit" disabled={!!syncingId}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium flex-shrink-0"
                      style={{ background: syncingId ? '#fae3d4' : '#c15f3c', color: syncingId ? '#b1ada1' : '#fff' }}
                      onMouseEnter={(e) => { if (!syncingId) e.currentTarget.style.background = '#a8512f'; }}
                      onMouseLeave={(e) => { if (!syncingId) e.currentTarget.style.background = '#c15f3c'; }}>
                      <Plus size={14} /> Add
                    </button>
                  </form>

                  <p className="text-xs" style={{ color: '#b1ada1' }}>
                    <code style={{ color: '#c15f3c' }}>/in/</code> → <strong style={{ color: '#1a1a18' }}>Person</strong>
                    {' '}· <code style={{ color: '#c15f3c' }}>/company/</code> → <strong style={{ color: '#1a1a18' }}>Company</strong>
                    {' '}· Posts from last 30 days fetched on add
                  </p>

                  {competitors.length > 0 && (
                    <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #fae3d4' }}>
                      <div className="flex items-center gap-3 px-4 py-2.5 cursor-pointer select-none"
                        style={{ background: '#fdf3ee', borderBottom: '1px solid #fae3d4' }} onClick={toggleAll}>
                        {allChecked
                          ? <CheckSquare size={15} style={{ color: '#c15f3c', flexShrink: 0 }} />
                          : <Square size={15} style={{ color: '#b1ada1', flexShrink: 0 }} />}
                        <span className="text-xs font-medium" style={{ color: '#1a1a18' }}>
                          {allChecked ? 'Deselect all' : 'Select all'}
                        </span>
                      </div>
                      {competitors.map((c, i) => {
                        const checked   = checkedIds.has(c.id);
                        const isSyncing = syncingId === c.id;
                        const type      = c.type ?? 'person';
                        const colors    = ['#c15f3c', '#a8512f', '#d07550', '#8f4428'];
                        const avatarBg  = colors[(c.name.charCodeAt(0) || 0) % colors.length];
                        return (
                          <div key={c.id} className="flex items-center gap-3 px-4 py-3 cursor-pointer"
                            style={{ borderBottom: i < competitors.length - 1 ? '1px solid #fdf3ee' : 'none', background: checked ? '#fdf3ee' : 'transparent' }}
                            onClick={() => toggleCheck(c.id)}
                            onMouseEnter={(e) => { if (!checked) e.currentTarget.style.background = '#fdf3ee'; }}
                            onMouseLeave={(e) => { if (!checked) e.currentTarget.style.background = 'transparent'; }}>
                            {checked
                              ? <CheckSquare size={15} style={{ color: '#c15f3c', flexShrink: 0 }} />
                              : <Square size={15} style={{ color: '#b1ada1', flexShrink: 0 }} />}
                            <div className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-semibold flex-shrink-0"
                              style={{ background: avatarBg }}>{initials(c.name)}</div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-0.5">
                                <span className="text-sm font-medium truncate" style={{ color: '#1a1a18' }}>{c.name}</span>
                                <TypeBadge type={type} />
                                {isSyncing && (
                                  <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium"
                                    style={{ background: '#fdf3ee', color: '#c15f3c' }}>
                                    <Loader2 size={10} className="animate-spin" /> Fetching posts…
                                  </span>
                                )}
                              </div>
                              <a href={c.url} target="_blank" rel="noopener noreferrer"
                                className="text-xs flex items-center gap-1 w-fit hover:underline" style={{ color: '#b1ada1' }}
                                onClick={(e) => e.stopPropagation()}>
                                {c.url.replace('https://', '').replace('http://', '')} <ExternalLink size={10} />
                              </a>
                            </div>
                            <button className="p-1.5 rounded-lg flex-shrink-0" style={{ color: '#b1ada1' }}
                              onClick={(e) => { e.stopPropagation(); setArchiveConfirm({ id: c.id, name: c.name }); }}
                              title="Archive competitor"
                              onMouseEnter={(e) => { e.currentTarget.style.color = '#c15f3c'; e.currentTarget.style.background = '#fae3d4'; }}
                              onMouseLeave={(e) => { e.currentTarget.style.color = '#b1ada1'; e.currentTarget.style.background = 'transparent'; }}>
                              <Trash2 size={14} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  {archivedCompetitors.length === 0 ? (
                    <div className="py-10 text-center">
                      <p className="text-sm" style={{ color: '#b1ada1' }}>No archived competitors.</p>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-3 px-4 py-2.5 cursor-pointer select-none"
                        style={{ background: '#fdf3ee', borderBottom: '1px solid #fae3d4' }} onClick={toggleAllArchived}>
                        {allArchivedChecked
                          ? <CheckSquare size={15} style={{ color: '#c15f3c', flexShrink: 0 }} />
                          : <Square size={15} style={{ color: '#b1ada1', flexShrink: 0 }} />}
                        <span className="text-xs font-medium" style={{ color: '#1a1a18' }}>
                          {allArchivedChecked ? 'Deselect all' : 'Select all'}
                        </span>
                      </div>
                      {archivedCompetitors.map((c, i) => {
                        const checked  = archivedCheckedIds.has(c.id);
                        const type     = c.type ?? 'person';
                        const colors   = ['#c15f3c', '#a8512f', '#d07550', '#8f4428'];
                        const avatarBg = colors[(c.name.charCodeAt(0) || 0) % colors.length];
                        return (
                          <div key={c.id} className="flex items-center gap-3 px-4 py-3 cursor-pointer"
                            style={{ borderBottom: i < archivedCompetitors.length - 1 ? '1px solid #fdf3ee' : 'none', background: checked ? '#fdf3ee' : 'transparent' }}
                            onClick={() => toggleArchivedCheck(c.id)}
                            onMouseEnter={(e) => { if (!checked) e.currentTarget.style.background = '#fdf3ee'; }}
                            onMouseLeave={(e) => { if (!checked) e.currentTarget.style.background = 'transparent'; }}>
                            {checked
                              ? <CheckSquare size={15} style={{ color: '#c15f3c', flexShrink: 0 }} />
                              : <Square size={15} style={{ color: '#b1ada1', flexShrink: 0 }} />}
                            <div className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-semibold flex-shrink-0"
                              style={{ background: avatarBg }}>{initials(c.name)}</div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-0.5">
                                <span className="text-sm font-medium truncate" style={{ color: '#1a1a18' }}>{c.name}</span>
                                <TypeBadge type={type} />
                                <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium flex-shrink-0"
                                  style={{ background: '#f4f3ee', color: '#b1ada1' }}>
                                  <Archive size={9} /> Archived
                                </span>
                              </div>
                              <a href={c.url} target="_blank" rel="noopener noreferrer"
                                className="text-xs flex items-center gap-1 w-fit hover:underline" style={{ color: '#b1ada1' }}
                                onClick={(e) => e.stopPropagation()}>
                                {c.url.replace('https://', '').replace('http://', '')} <ExternalLink size={10} />
                              </a>
                            </div>
                            <button className="p-1.5 rounded-lg flex-shrink-0" style={{ color: '#b1ada1' }}
                              onClick={(e) => { e.stopPropagation(); setDeleteCompetitorConfirm({ id: c.id, name: c.name }); }}
                              title="Permanently delete"
                              onMouseEnter={(e) => { e.currentTarget.style.color = '#ef4444'; e.currentTarget.style.background = '#fee2e2'; }}
                              onMouseLeave={(e) => { e.currentTarget.style.color = '#b1ada1'; e.currentTarget.style.background = 'transparent'; }}>
                              <Trash2 size={14} />
                            </button>
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* ── SECTION B: Post Finder ── */}
            <PostURLFinder
              targetUrls={targetUrls}
              onPostsSelected={() => {}}
              onScrapeDone={handleScrapeDone}
              autoRun={autoRun}
            />

            {/* ── SECTION C: Post Tracking ── */}
            {trackedPosts.length > 0 && (
              <div className="rounded-xl overflow-hidden" style={{ background: '#fff', border: '1px solid #fae3d4' }}>
                <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: '1px solid #fae3d4' }}>
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: '#fdf3ee' }}>
                    <Bookmark size={15} style={{ color: '#c15f3c' }} />
                  </div>
                  <div className="flex-1">
                    <p className="font-serif font-semibold text-sm" style={{ color: '#1a1a18' }}>Post Tracking</p>
                    <p className="text-xs" style={{ color: '#b1ada1' }}>
                      {activePosts.length} active · {archivedPosts.length} archived · Uncheck to archive
                    </p>
                  </div>
                  {checkedPostUrls.size > 0 && (
                    <button
                      onClick={() => setBulkDeletePostsConfirm(true)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium flex-shrink-0"
                      style={{ background: '#fee2e2', color: '#ef4444', border: '1px solid #fca5a5' }}
                      onMouseEnter={(e) => e.currentTarget.style.background = '#fecaca'}
                      onMouseLeave={(e) => e.currentTarget.style.background = '#fee2e2'}
                    >
                      <Trash2 size={12} /> Delete {checkedPostUrls.size} selected
                    </button>
                  )}
                  <div className="flex items-center gap-1 p-1 rounded-xl" style={{ background: '#f4f3ee', border: '1px solid #fae3d4' }}>
                    {[['active', 'Active'], ['archived', 'Archived'], ['all', 'All']].map(([val, label]) => (
                      <button key={val} onClick={() => setPostFilter(val)}
                        className="px-3 py-1 rounded-lg text-xs font-medium"
                        style={{ background: postFilter === val ? '#c15f3c' : 'transparent', color: postFilter === val ? '#fff' : '#b1ada1' }}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  {displayedPosts.length === 0 ? (
                    <div className="py-8 text-center">
                      <p className="text-sm" style={{ color: '#b1ada1' }}>
                        {postFilter === 'archived' ? 'No archived posts.' : 'No active posts.'}
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-3 px-4 py-2.5 cursor-pointer select-none"
                        style={{ background: '#fdf3ee', borderBottom: '1px solid #fae3d4' }} onClick={toggleAllPosts}>
                        {allPostsChecked
                          ? <CheckSquare size={15} style={{ color: '#c15f3c', flexShrink: 0 }} />
                          : <Square size={15} style={{ color: '#b1ada1', flexShrink: 0 }} />}
                        <span className="text-xs font-medium" style={{ color: '#1a1a18' }}>
                          {allPostsChecked ? 'Deselect all' : 'Select all'} · {displayedPosts.length} post{displayedPosts.length !== 1 ? 's' : ''}
                        </span>
                      </div>
                      {displayedPosts.map((p, i) => {
                        const isTracked  = p.tracked !== false;
                        const isSelected = checkedPostUrls.has(p.url);
                        const meta       = TYPE_COLORS[p.type] ?? TYPE_COLORS.text;
                        return (
                          <div key={p.url} className="flex items-center gap-3 px-4 py-3 cursor-pointer"
                            style={{ borderBottom: i < displayedPosts.length - 1 ? '1px solid #fdf3ee' : 'none', opacity: isTracked ? 1 : 0.6, background: isSelected ? '#fdf3ee' : 'transparent' }}
                            onClick={() => togglePostTracked(p.url, isTracked)}
                            onMouseEnter={(e) => { if (!isSelected) e.currentTarget.style.background = '#fdf3ee'; }}
                            onMouseLeave={(e) => { e.currentTarget.style.background = isSelected ? '#fdf3ee' : 'transparent'; }}>
                            <div onClick={(e) => { e.stopPropagation(); togglePostCheck(p.url); }} className="flex-shrink-0 cursor-pointer">
                              {isSelected
                                ? <CheckSquare size={14} style={{ color: '#c15f3c' }} />
                                : <Square size={14} style={{ color: '#b1ada1' }} />}
                            </div>
                            {isTracked
                              ? <CheckSquare size={14} style={{ color: '#c15f3c', flexShrink: 0 }} />
                              : <Square size={14} style={{ color: '#b1ada1', flexShrink: 0 }} />}
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium flex-shrink-0"
                              style={{ background: meta.bg, color: meta.color }}>
                              <meta.Icon size={9} /> {meta.label}
                            </span>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium truncate" style={{ color: '#1a1a18' }}>{p.author || '—'}</p>
                              <a href={p.url} target="_blank" rel="noopener noreferrer"
                                className="text-xs truncate block hover:underline" style={{ color: '#c15f3c' }}
                                onClick={(e) => e.stopPropagation()}>
                                {p.url.replace('https://', '')}
                              </a>
                            </div>
                            {!isTracked && (
                              <div className="flex items-center gap-2 flex-shrink-0">
                                <span className="text-xs flex items-center gap-1" style={{ color: '#b1ada1' }}>
                                  <BookmarkX size={11} /> Archived
                                </span>
                                <button
                                  className="p-1 rounded-lg"
                                  style={{ color: '#b1ada1' }}
                                  title="Permanently delete"
                                  onClick={(e) => { e.stopPropagation(); setDeletePostConfirm({ url: p.url, id: p.id }); }}
                                  onMouseEnter={(e) => { e.currentTarget.style.color = '#ef4444'; e.currentTarget.style.background = '#fee2e2'; }}
                                  onMouseLeave={(e) => { e.currentTarget.style.color = '#b1ada1'; e.currentTarget.style.background = 'transparent'; }}>
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>
              </div>
            )}

          </div>
        </main>
      </div>

      {modal && (
        <PostSelectionModal
          competitor={modal.competitor}
          posts={modal.posts}
          onConfirm={handleModalConfirm}
          onCancel={handleModalCancel}
        />
      )}

      {deleteCompetitorConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(26,26,24,0.5)', backdropFilter: 'blur(4px)' }}>
          <div className="w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl"
            style={{ background: '#fff', border: '1px solid #fae3d4' }}>
            <div className="px-6 pt-6 pb-4" style={{ borderBottom: '1px solid #fae3d4' }}>
              <div className="flex items-center gap-3 mb-1">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                  style={{ background: '#fee2e2' }}>
                  <Trash2 size={14} style={{ color: '#ef4444' }} />
                </div>
                <p className="font-serif font-semibold text-base" style={{ color: '#1a1a18' }}>
                  Permanently delete?
                </p>
              </div>
              <p className="text-sm mt-2" style={{ color: '#b1ada1' }}>
                <strong style={{ color: '#1a1a18' }}>{deleteCompetitorConfirm.name}</strong> and all their
                associated posts and engagement data will be permanently deleted. This cannot be undone.
              </p>
            </div>
            <div className="p-4 space-y-2">
              <button
                onClick={handleDeleteCompetitor}
                disabled={deleting}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold"
                style={{ background: deleting ? '#fca5a5' : '#ef4444', color: '#fff', cursor: deleting ? 'not-allowed' : 'pointer' }}
                onMouseEnter={(e) => { if (!deleting) e.currentTarget.style.background = '#dc2626'; }}
                onMouseLeave={(e) => { if (!deleting) e.currentTarget.style.background = '#ef4444'; }}>
                {deleting ? <><Loader2 size={14} className="animate-spin" /> Deleting…</> : 'Delete permanently'}
              </button>
              <button
                onClick={() => setDeleteCompetitorConfirm(null)}
                disabled={deleting}
                className="w-full px-4 py-2 rounded-xl text-sm font-medium"
                style={{ color: '#b1ada1', cursor: deleting ? 'not-allowed' : 'pointer' }}
                onMouseEnter={(e) => { if (!deleting) e.currentTarget.style.color = '#1a1a18'; }}
                onMouseLeave={(e) => { if (!deleting) e.currentTarget.style.color = '#b1ada1'; }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {deletePostConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(26,26,24,0.5)', backdropFilter: 'blur(4px)' }}>
          <div className="w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl"
            style={{ background: '#fff', border: '1px solid #fae3d4' }}>
            <div className="px-6 pt-6 pb-4" style={{ borderBottom: '1px solid #fae3d4' }}>
              <div className="flex items-center gap-3 mb-1">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                  style={{ background: '#fee2e2' }}>
                  <Trash2 size={14} style={{ color: '#ef4444' }} />
                </div>
                <p className="font-serif font-semibold text-base" style={{ color: '#1a1a18' }}>
                  Delete this post?
                </p>
              </div>
              <p className="text-sm mt-2" style={{ color: '#b1ada1' }}>
                This post and all its engagement data will be permanently deleted. This cannot be undone.
              </p>
            </div>
            <div className="p-4 space-y-2">
              <button
                onClick={handleDeletePost}
                disabled={deleting}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold"
                style={{ background: deleting ? '#fca5a5' : '#ef4444', color: '#fff', cursor: deleting ? 'not-allowed' : 'pointer' }}
                onMouseEnter={(e) => { if (!deleting) e.currentTarget.style.background = '#dc2626'; }}
                onMouseLeave={(e) => { if (!deleting) e.currentTarget.style.background = '#ef4444'; }}>
                {deleting ? <><Loader2 size={14} className="animate-spin" /> Deleting…</> : 'Delete permanently'}
              </button>
              <button
                onClick={() => setDeletePostConfirm(null)}
                disabled={deleting}
                className="w-full px-4 py-2 rounded-xl text-sm font-medium"
                style={{ color: '#b1ada1', cursor: deleting ? 'not-allowed' : 'pointer' }}
                onMouseEnter={(e) => { if (!deleting) e.currentTarget.style.color = '#1a1a18'; }}
                onMouseLeave={(e) => { if (!deleting) e.currentTarget.style.color = '#b1ada1'; }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {archiveConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(26,26,24,0.5)', backdropFilter: 'blur(4px)' }}>
          <div className="w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl"
            style={{ background: '#fff', border: '1px solid #fae3d4' }}>
            <div className="px-6 pt-6 pb-4" style={{ borderBottom: '1px solid #fae3d4' }}>
              <div className="flex items-center gap-3 mb-1">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                  style={{ background: '#fdf3ee' }}>
                  <Archive size={14} style={{ color: '#c15f3c' }} />
                </div>
                <p className="font-serif font-semibold text-base" style={{ color: '#1a1a18' }}>
                  Archive competitor?
                </p>
              </div>
              <p className="text-sm mt-2" style={{ color: '#b1ada1' }}>
                <strong style={{ color: '#1a1a18' }}>{archiveConfirm.name}</strong> will be archived.
                Do you also want to archive their tracked posts and engagement data?
              </p>
            </div>
            <div className="p-4 space-y-2">
              <button
                onClick={handleArchiveWithPosts}
                disabled={archiving}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold"
                style={{
                  background: archiving ? '#fae3d4' : '#c15f3c',
                  color: archiving ? '#b1ada1' : '#fff',
                  cursor: archiving ? 'not-allowed' : 'pointer',
                }}
                onMouseEnter={(e) => { if (!archiving) e.currentTarget.style.background = '#a8512f'; }}
                onMouseLeave={(e) => { if (!archiving) e.currentTarget.style.background = '#c15f3c'; }}>
                {archiving ? <><Loader2 size={14} className="animate-spin" /> Archiving…</> : 'Archive competitor + posts'}
              </button>
              <button
                onClick={handleArchiveOnly}
                disabled={archiving}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium"
                style={{
                  background: '#fdf3ee', color: '#8f4428',
                  border: '1px solid #fae3d4',
                  cursor: archiving ? 'not-allowed' : 'pointer',
                }}
                onMouseEnter={(e) => { if (!archiving) e.currentTarget.style.background = '#fae3d4'; }}
                onMouseLeave={(e) => { if (!archiving) e.currentTarget.style.background = '#fdf3ee'; }}>
                Archive competitor only
              </button>
              <button
                onClick={() => setArchiveConfirm(null)}
                disabled={archiving}
                className="w-full px-4 py-2 rounded-xl text-sm font-medium"
                style={{ color: '#b1ada1', cursor: archiving ? 'not-allowed' : 'pointer' }}
                onMouseEnter={(e) => { if (!archiving) e.currentTarget.style.color = '#1a1a18'; }}
                onMouseLeave={(e) => { if (!archiving) e.currentTarget.style.color = '#b1ada1'; }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {bulkArchiveConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(26,26,24,0.5)', backdropFilter: 'blur(4px)' }}>
          <div className="w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl"
            style={{ background: '#fff', border: '1px solid #fae3d4' }}>
            <div className="px-6 pt-6 pb-4" style={{ borderBottom: '1px solid #fae3d4' }}>
              <div className="flex items-center gap-3 mb-1">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: '#fdf3ee' }}>
                  <Archive size={14} style={{ color: '#c15f3c' }} />
                </div>
                <p className="font-serif font-semibold text-base" style={{ color: '#1a1a18' }}>Archive {checkedIds.size} competitors?</p>
              </div>
              <p className="text-sm mt-2" style={{ color: '#b1ada1' }}>
                This will archive {checkedIds.size} selected competitor{checkedIds.size !== 1 ? 's' : ''} and their tracked posts and engagement data.
              </p>
            </div>
            <div className="p-4 space-y-2">
              <button onClick={handleBulkArchive} disabled={archiving}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold"
                style={{ background: archiving ? '#fae3d4' : '#c15f3c', color: archiving ? '#b1ada1' : '#fff', cursor: archiving ? 'not-allowed' : 'pointer' }}
                onMouseEnter={(e) => { if (!archiving) e.currentTarget.style.background = '#a8512f'; }}
                onMouseLeave={(e) => { if (!archiving) e.currentTarget.style.background = '#c15f3c'; }}>
                {archiving ? <><Loader2 size={14} className="animate-spin" /> Archiving…</> : `Archive ${checkedIds.size} competitor${checkedIds.size !== 1 ? 's' : ''}`}
              </button>
              <button onClick={() => setBulkArchiveConfirm(false)} disabled={archiving}
                className="w-full px-4 py-2 rounded-xl text-sm font-medium"
                style={{ color: '#b1ada1', cursor: archiving ? 'not-allowed' : 'pointer' }}
                onMouseEnter={(e) => { if (!archiving) e.currentTarget.style.color = '#1a1a18'; }}
                onMouseLeave={(e) => { if (!archiving) e.currentTarget.style.color = '#b1ada1'; }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {bulkDeleteArchivedConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(26,26,24,0.5)', backdropFilter: 'blur(4px)' }}>
          <div className="w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl"
            style={{ background: '#fff', border: '1px solid #fae3d4' }}>
            <div className="px-6 pt-6 pb-4" style={{ borderBottom: '1px solid #fae3d4' }}>
              <div className="flex items-center gap-3 mb-1">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: '#fee2e2' }}>
                  <Trash2 size={14} style={{ color: '#ef4444' }} />
                </div>
                <p className="font-serif font-semibold text-base" style={{ color: '#1a1a18' }}>Delete {archivedCheckedIds.size} competitors?</p>
              </div>
              <p className="text-sm mt-2" style={{ color: '#b1ada1' }}>
                {archivedCheckedIds.size} competitor{archivedCheckedIds.size !== 1 ? 's' : ''} and all associated posts and engagement data will be permanently deleted. This cannot be undone.
              </p>
            </div>
            <div className="p-4 space-y-2">
              <button onClick={handleBulkDeleteArchived} disabled={deleting}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold"
                style={{ background: deleting ? '#fca5a5' : '#ef4444', color: '#fff', cursor: deleting ? 'not-allowed' : 'pointer' }}
                onMouseEnter={(e) => { if (!deleting) e.currentTarget.style.background = '#dc2626'; }}
                onMouseLeave={(e) => { if (!deleting) e.currentTarget.style.background = '#ef4444'; }}>
                {deleting ? <><Loader2 size={14} className="animate-spin" /> Deleting…</> : 'Delete permanently'}
              </button>
              <button onClick={() => setBulkDeleteArchivedConfirm(false)} disabled={deleting}
                className="w-full px-4 py-2 rounded-xl text-sm font-medium"
                style={{ color: '#b1ada1', cursor: deleting ? 'not-allowed' : 'pointer' }}
                onMouseEnter={(e) => { if (!deleting) e.currentTarget.style.color = '#1a1a18'; }}
                onMouseLeave={(e) => { if (!deleting) e.currentTarget.style.color = '#b1ada1'; }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {bulkDeletePostsConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(26,26,24,0.5)', backdropFilter: 'blur(4px)' }}>
          <div className="w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl"
            style={{ background: '#fff', border: '1px solid #fae3d4' }}>
            <div className="px-6 pt-6 pb-4" style={{ borderBottom: '1px solid #fae3d4' }}>
              <div className="flex items-center gap-3 mb-1">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: '#fee2e2' }}>
                  <Trash2 size={14} style={{ color: '#ef4444' }} />
                </div>
                <p className="font-serif font-semibold text-base" style={{ color: '#1a1a18' }}>Delete {checkedPostUrls.size} posts?</p>
              </div>
              <p className="text-sm mt-2" style={{ color: '#b1ada1' }}>
                {checkedPostUrls.size} post{checkedPostUrls.size !== 1 ? 's' : ''} and all their engagement data will be permanently deleted. This cannot be undone.
              </p>
            </div>
            <div className="p-4 space-y-2">
              <button onClick={handleBulkDeletePosts} disabled={deleting}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold"
                style={{ background: deleting ? '#fca5a5' : '#ef4444', color: '#fff', cursor: deleting ? 'not-allowed' : 'pointer' }}
                onMouseEnter={(e) => { if (!deleting) e.currentTarget.style.background = '#dc2626'; }}
                onMouseLeave={(e) => { if (!deleting) e.currentTarget.style.background = '#ef4444'; }}>
                {deleting ? <><Loader2 size={14} className="animate-spin" /> Deleting…</> : 'Delete permanently'}
              </button>
              <button onClick={() => setBulkDeletePostsConfirm(false)} disabled={deleting}
                className="w-full px-4 py-2 rounded-xl text-sm font-medium"
                style={{ color: '#b1ada1', cursor: deleting ? 'not-allowed' : 'pointer' }}
                onMouseEnter={(e) => { if (!deleting) e.currentTarget.style.color = '#1a1a18'; }}
                onMouseLeave={(e) => { if (!deleting) e.currentTarget.style.color = '#b1ada1'; }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
