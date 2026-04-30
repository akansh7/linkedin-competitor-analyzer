import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import Header from '../components/Header';
import {
  trackedPostsApi, engagementsApi, urlToPostId,
  runEngagementScraper, settingsApi, icpApi, checkIcp, enrichProfiles, startIcpJob, icpScheduleApi,
} from '../services/api';
import {
  Zap, RefreshCw, Download, Search, ThumbsUp, MessageSquare,
  User, ExternalLink, AlertCircle, Loader2, Calendar, Clock,
  Users, BarChart2, ChevronDown, ChevronUp, Target, CheckCircle,
  Heart, Star, Award, Lightbulb, Smile,
} from 'lucide-react';

const REACTION_LABELS = {
  LIKE: 'Liked', EMPATHY: 'Empathized', PRAISE: 'Celebrated',
  APPRECIATION: 'Appreciated', INTEREST: 'Curious', ENTERTAINMENT: 'Funny',
};

const REACTION_ICONS = {
  LIKE: ThumbsUp, EMPATHY: Heart, PRAISE: Star,
  APPRECIATION: Award, INTEREST: Lightbulb, ENTERTAINMENT: Smile,
};

const REACTION_COLORS = {
  LIKE:          { bg: '#fdf3ee', color: '#c15f3c' },
  EMPATHY:       { bg: '#fae3d4', color: '#a8512f' },
  PRAISE:        { bg: '#fdf3ee', color: '#d07550' },
  APPRECIATION:  { bg: '#fae3d4', color: '#8f4428' },
  INTEREST:      { bg: '#f4f3ee', color: '#b1ada1' },
  ENTERTAINMENT: { bg: '#fdf3ee', color: '#c15f3c' },
  Commented:     { bg: '#fae3d4', color: '#8f4428' },
};

const FREQ_OPTIONS = ['Daily', 'Weekly', 'Biweekly'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const FREQ_MS = { Daily: 86_400_000, Weekly: 604_800_000, Biweekly: 1_209_600_000 };

function simpleHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  return Math.abs(h).toString(36);
}

function exportCSV(people, icpResults = {}) {
  const header = ['Name', 'Occupation', 'Actions', 'Comment(s)', 'Profile URL', 'Post URL(s)', 'ICP Match'];
  const lines = [
    header.join(','),
    ...people.map((p) => {
      const actions  = [...new Set([
        ...p.reactions.map((r) => REACTION_LABELS[r.reaction_type] ?? r.action),
        ...(p.comments.length ? ['Commented'] : []),
      ])].join('; ');
      const comments = p.comments.map((c) => c.comment).filter(Boolean).join(' | ');
      const postUrls = p.postUrls.join('; ');
      const icpResult = icpResults[p.profile_url];
      const isIcp = icpResult ? (icpResult.match ? 'Yes' : 'No') : 'Not checked';
      return [p.name, p.occupation, actions, comments, p.profile_url, postUrls, isIcp]
        .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
        .join(',');
    }),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `engagement_${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function loadSchedule() {
  try { return JSON.parse(localStorage.getItem('li_sync_schedule') || 'null'); } catch { return null; }
}
function saveSchedule(s) { localStorage.setItem('li_sync_schedule', JSON.stringify(s)); }

const DEFAULT_SCHEDULE = { enabled: false, frequency: 'Weekly', day: 1, hour: 9, lastRun: 0 };

const inputStyle = {
  background: '#f4f3ee', border: '1px solid #fae3d4', borderRadius: '10px',
  padding: '6px 12px', fontSize: '14px', color: '#1a1a18', outline: 'none', fontFamily: 'inherit',
};

export default function Posts() {
  const [rows,         setRows]         = useState([]);
  const [trackedPosts, setTrackedPosts] = useState([]);
  const [loading,      setLoading]      = useState(false);
  const [initLoading,  setInitLoading]  = useState(true);
  const [error,        setError]        = useState('');
  const [search,       setSearch]       = useState('');
  const [kindFilter,   setKindFilter]   = useState('All');
  const [reactionFilter, setReactionFilter] = useState('All');
  const [selectedPostId, setSelectedPostId] = useState(null);
  const [schedule,    setSchedule]    = useState(() => loadSchedule() ?? DEFAULT_SCHEDULE);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [syncStatus,  setSyncStatus]  = useState('');
  const [lastSynced,  setLastSynced]  = useState(() => loadSchedule()?.lastRun ?? 0);
  const [hasToken,    setHasToken]    = useState(true);
  const [elapsed,     setElapsed]     = useState(0);
  const elapsedRef = useRef(null);

  // ICP state
  const [icpEnabled,   setIcpEnabled]   = useState(false);
  const [icpMode,      setIcpMode]      = useState('surface');
  const [icpResults,   setIcpResults]   = useState({});
  const [icpChecking,  setIcpChecking]  = useState(false);
  const [icpProgress,  setIcpProgress]  = useState({ done: 0, total: 0 });
  const [icpCriteria,  setIcpCriteria]  = useState('');
  const [icpError,     setIcpError]     = useState('');
  const [icpJobId,     setIcpJobId]     = useState(null);
  const [icpStopping,  setIcpStopping]  = useState(false);
  const [icpScheduleDue, setIcpScheduleDue] = useState(false);
  const [icpSched,     setIcpSched]     = useState(null);
  const [showCsvMenu,  setShowCsvMenu]  = useState(false);
  const csvMenuRef = useRef(null);
  const pollRef         = useRef(null);
  const cancelEnrichRef = useRef(false);

  const startPolling = useCallback((jobId) => {
    clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      const job = await icpApi.getJob(jobId);
      if (!job) return;
      setIcpProgress({ done: job.done, total: job.total });
      const results = await icpApi.getResults();
      const map = {};
      results.forEach((r) => { map[r.profile_url] = { match: r.is_match, reason: r.reason, criteriaHash: r.criteria_hash }; });
      setIcpResults(map);
      if (job.status !== 'running') {
        clearInterval(pollRef.current);
        setIcpChecking(false);
        setIcpJobId(null);
        setIcpStopping(false);
        if (job.status === 'failed' && job.error) setIcpError(job.error);
      }
    }, 2000);
  }, []);

  // Cleanup polling on unmount
  useEffect(() => () => clearInterval(pollRef.current), []);

  const SCHED_FREQ_MS = { Daily: 86_400_000, Weekly: 604_800_000, Biweekly: 1_209_600_000 };

  useEffect(() => {
    Promise.all([
      settingsApi.hasApiKey(),
      settingsApi.getIcpCriteria(),
      icpApi.getResults(),
      icpApi.getActiveJob(),
      engagementsApi.list(),
      trackedPostsApi.list(),
      icpScheduleApi.get(),
    ]).then(([hasKey, criteria, existingResults, activeJob, engRows, posts, sched]) => {
      setHasToken(hasKey);
      setIcpCriteria(criteria);
      setIcpSched(sched);

      const resultsMap = {};
      existingResults.forEach((r) => {
        resultsMap[r.profile_url] = { match: r.is_match, reason: r.reason, criteriaHash: r.criteria_hash };
      });
      setIcpResults(resultsMap);

      setRows(engRows);
      setTrackedPosts(posts);

      // Build pending helper (reused below)
      const buildPending = (criteriaHash) => {
        const activePosts_ = posts.filter((p) => p.tracked !== false);
        const activePostIds_ = new Set(activePosts_.map((p) => p.id));
        const activeEngs_ = engRows.filter((r) => !r.post_id || activePostIds_.has(r.post_id));
        const seen = new Set();
        const pending = [];
        for (const row of activeEngs_) {
          const key = row.profile_url || row.name;
          if (key && !seen.has(key)) {
            seen.add(key);
            if (!resultsMap[key] || resultsMap[key].criteriaHash !== criteriaHash) {
              pending.push({ profile_url: row.profile_url, name: row.name, headline: row.occupation, experience: [] });
            }
          }
        }
        return pending;
      };

      if (activeJob) {
        setIcpJobId(activeJob.id);
        setIcpMode(activeJob.mode);
        setIcpChecking(true);
        setIcpEnabled(true);
        setIcpProgress({ done: activeJob.done, total: activeJob.total });
        startPolling(activeJob.id);

        // Re-invoke edge function in case it died on client disconnect (surface mode only)
        if (activeJob.mode === 'surface' && criteria) {
          const pending = buildPending(activeJob.criteria_hash);
          if (pending.length > 0) startIcpJob(activeJob.id, pending, criteria, activeJob.criteria_hash, 'surface');
        }
      } else if (sched.enabled && criteria) {
        // ICP auto-schedule check
        const interval = SCHED_FREQ_MS[sched.frequency] ?? SCHED_FREQ_MS.Weekly;
        const lastRun  = sched.lastRun ? new Date(sched.lastRun).getTime() : 0;
        if (Date.now() - lastRun >= interval) {
          const criteriaHash = simpleHash(criteria);
          const pending = buildPending(criteriaHash);
          if (pending.length > 0) {
            if (sched.mode === 'surface') {
              // Auto-trigger silently
              icpApi.createJob({ mode: 'surface', criteriaHash, total: pending.length }).then((jobId) => {
                setIcpJobId(jobId);
                setIcpMode('surface');
                setIcpChecking(true);
                setIcpEnabled(true);
                setIcpProgress({ done: 0, total: pending.length });
                startIcpJob(jobId, pending, criteria, criteriaHash, 'surface');
                startPolling(jobId);
              });
              icpScheduleApi.set({ ...sched, lastRun: Date.now() });
            } else {
              // Enriched: prompt user — open panel + show "due" badge
              setIcpMode('enriched');
              setIcpEnabled(true);
              setIcpScheduleDue(true);
            }
          } else {
            // Nothing pending — just refresh last_run
            icpScheduleApi.set({ ...sched, lastRun: Date.now() });
          }
        }
      }
    }).finally(() => setInitLoading(false));
  }, [startPolling]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close CSV dropdown on outside click
  useEffect(() => {
    if (!showCsvMenu) return;
    const handler = (e) => {
      if (csvMenuRef.current && !csvMenuRef.current.contains(e.target)) setShowCsvMenu(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showCsvMenu]);

  const activePosts  = trackedPosts.filter((p) => p.tracked !== false);
  const trackedCount = activePosts.length;

  const syncNow = useCallback(async () => {
    const apiKeyExists = await settingsApi.hasApiKey();
    if (!apiKeyExists) { setError('Save your Apify token in Settings first.'); return; }
    const allPosts = await trackedPostsApi.list();
    setTrackedPosts(allPosts);
    const currentActivePosts = allPosts.filter((p) => p.tracked !== false);
    if (!currentActivePosts.length) { setError('No active tracked posts. Go to Competitor Management to track posts.'); return; }

    setError(''); setLoading(true); setSyncStatus('Starting…'); setElapsed(0);
    elapsedRef.current = setInterval(() => setElapsed((s) => s + 1), 1000);
    try {
      const urls       = currentActivePosts.map((p) => p.url);
      const urlToIdMap = Object.fromEntries(currentActivePosts.map((p) => [p.url, p.id ?? urlToPostId(p.url)]));
      const activePostIds = currentActivePosts.map((p) => p.id ?? urlToPostId(p.url));

      const normalized = await runEngagementScraper(urls, urlToIdMap, setSyncStatus);

      await engagementsApi.mergeForPosts(normalized, activePostIds);
      const fresh = await engagementsApi.list();
      setRows(fresh);

      const now = Date.now();
      setLastSynced(now);
      const updated = { ...schedule, lastRun: now };
      setSchedule(updated);
      saveSchedule(updated);
    } catch (err) { setError(err.message); }
    finally {
      clearInterval(elapsedRef.current);
      setLoading(false); setSyncStatus('');
    }
  }, [schedule]);

  useEffect(() => {
    if (!schedule.enabled || initLoading) return;
    const interval = FREQ_MS[schedule.frequency] ?? FREQ_MS.Weekly;
    if (Date.now() - (schedule.lastRun ?? 0) >= interval) syncNow();
  }, [initLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateSchedule = (patch) => {
    const updated = { ...schedule, ...patch };
    setSchedule(updated);
    saveSchedule(updated);
  };

  // Only show engagements for active (non-archived) posts
  const activePostIds    = new Set(activePosts.map((p) => p.id));
  const activeEngagements = rows.filter((r) => !r.post_id || activePostIds.has(r.post_id));

  const reactions     = activeEngagements.filter((r) => r.kind === 'reaction');
  const comments      = activeEngagements.filter((r) => r.kind === 'comment');
  const unique        = new Set(activeEngagements.map((r) => r.profile_url).filter(Boolean)).size;
  const reactionTypes = [...new Set(reactions.map((r) => r.reaction_type))];

  const filteredEngagement = activeEngagements.filter((r) => {
    if (selectedPostId && r.post_id !== selectedPostId) return false;
    if (kindFilter === 'Reactions' && r.kind !== 'reaction') return false;
    if (kindFilter === 'Comments'  && r.kind !== 'comment')  return false;
    if (kindFilter === 'Reactions' && reactionFilter !== 'All' && r.reaction_type !== reactionFilter) return false;
    if (search && !r.name?.toLowerCase().includes(search.toLowerCase()) &&
        !r.occupation?.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  // Group by person — collect all post URLs per person
  const groupedPeople = Object.values(
    filteredEngagement.reduce((acc, row) => {
      const key = row.profile_url || row.name || String(row.id);
      if (!acc[key]) {
        acc[key] = { key, name: row.name, occupation: row.occupation,
          profile_url: row.profile_url, avatar: row.avatar, reactions: [], comments: [],
          postUrls: new Set() };
      }
      if (row.kind === 'reaction') acc[key].reactions.push(row);
      else acc[key].comments.push(row);
      if (row.post_url) acc[key].postUrls.add(row.post_url);
      return acc;
    }, {})
  ).map((p) => ({ ...p, postUrls: Array.from(p.postUrls) }));

  // All active people regardless of search/kind/post filters — used for ICP stats & checks
  const allGroupedPeople = Object.values(
    activeEngagements.reduce((acc, row) => {
      const key = row.profile_url || row.name || String(row.id);
      if (!acc[key]) {
        acc[key] = { key, name: row.name, occupation: row.occupation,
          profile_url: row.profile_url, avatar: row.avatar, reactions: [], comments: [],
          postUrls: new Set() };
      }
      if (row.kind === 'reaction') acc[key].reactions.push(row);
      else acc[key].comments.push(row);
      if (row.post_url) acc[key].postUrls.add(row.post_url);
      return acc;
    }, {})
  ).map((p) => ({ ...p, postUrls: Array.from(p.postUrls) }));

  const runIcpCheck = async () => {
    if (!icpCriteria) { setIcpError('Define ICP criteria in Settings first.'); return; }
    if (!allGroupedPeople.length) return;
    setIcpError('');
    const criteriaHash = simpleHash(icpCriteria);

    const pending = allGroupedPeople.filter(
      (p) => !icpResults[p.profile_url] || icpResults[p.profile_url].criteriaHash !== criteriaHash
    );
    if (!pending.length) return;

    setIcpChecking(true);
    setIcpProgress({ done: 0, total: pending.length });
    cancelEnrichRef.current = false;

    let profiles = pending.map((p) => ({
      profile_url: p.profile_url, name: p.name, headline: p.occupation, experience: [],
    }));

    if (icpMode === 'enriched') {
      const profileUrls = pending.map((p) => p.profile_url).filter(Boolean);

      // Check DB cache first
      setIcpError('Looking up existing enriched data…');
      const cachedRows = await icpApi.getEnrichedProfiles(profileUrls);
      const enrichedMap = Object.fromEntries(cachedRows.map((r) => [r.profile_url, r.enriched_data]));

      // Only enrich profiles not yet cached
      const toEnrich = pending.filter((p) => p.profile_url && !enrichedMap[p.profile_url]);
      if (toEnrich.length > 0) {
        setIcpError(`Enriching ${toEnrich.length} new profile${toEnrich.length !== 1 ? 's' : ''} via Apify…`);
        try {
          const freshData = await enrichProfiles(toEnrich.map((p) => p.profile_url));
          if (cancelEnrichRef.current) { setIcpChecking(false); setIcpError(''); return; }

          // Save newly enriched data to Supabase
          await icpApi.saveEnrichedProfiles(
            toEnrich.map((p, i) => ({ profile_url: p.profile_url, enriched_data: freshData[i] }))
          );

          // Merge into map
          toEnrich.forEach((p, i) => { if (freshData[i]) enrichedMap[p.profile_url] = freshData[i]; });
        } catch (err) { setIcpError(err.message); setIcpChecking(false); return; }
      }

      // Build profiles from cache + surface fallback
      profiles = pending.map((p) => {
        const d = enrichedMap[p.profile_url];
        return d
          ? { ...d, profile_url: p.profile_url }
          : { profile_url: p.profile_url, name: p.name, headline: p.occupation, experience: [] };
      });
      setIcpError('');
    }

    try {
      const jobId = await icpApi.createJob({ mode: icpMode, criteriaHash, total: pending.length });
      setIcpJobId(jobId);
      setIcpScheduleDue(false);
      if (icpSched?.enabled) icpScheduleApi.set({ ...icpSched, lastRun: Date.now() });
      startIcpJob(jobId, profiles, icpCriteria, criteriaHash, icpMode);
      startPolling(jobId);
    } catch (err) {
      setIcpError(err.message);
      setIcpChecking(false);
    }
  };

  const icpMatchCount = allGroupedPeople.filter((p) => icpResults[p.profile_url]?.match).length;

  return (
    <div className="flex h-screen" style={{ background: '#f4f3ee' }}>
      <Sidebar />
      <div className="flex-1 flex flex-col overflow-hidden">
        <Header
          title="Post Engagements"
          subtitle="Reactions and comments from your tracked competitor posts"
          action={activeEngagements.length > 0 && (
            <div className="relative" ref={csvMenuRef}>
              <button
                onClick={() => setShowCsvMenu((v) => !v)}
                className="flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-lg"
                style={{ background: '#fff', color: '#c15f3c', border: '1px solid #fae3d4' }}
                onMouseEnter={(e) => e.currentTarget.style.background = '#fdf3ee'}
                onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}>
                <Download size={14} /> Export CSV <ChevronDown size={12} />
              </button>
              {showCsvMenu && (
                <div className="absolute right-0 top-full mt-1 rounded-xl overflow-hidden z-20"
                  style={{ background: '#fff', border: '1px solid #fae3d4', boxShadow: '0 4px 20px rgba(0,0,0,0.08)', minWidth: 180 }}>
                  <button
                    onClick={() => {
                      exportCSV(groupedPeople.filter((p) => icpResults[p.profile_url]?.match), icpResults);
                      setShowCsvMenu(false);
                    }}
                    className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-left transition-colors"
                    style={{ color: '#1a1a18' }}
                    onMouseEnter={(e) => e.currentTarget.style.background = '#fdf3ee'}
                    onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}>
                    <Target size={13} style={{ color: '#16a34a' }} /> Download ICP list
                  </button>
                  <div style={{ height: 1, background: '#fae3d4' }} />
                  <button
                    onClick={() => { exportCSV(groupedPeople, icpResults); setShowCsvMenu(false); }}
                    className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-left transition-colors"
                    style={{ color: '#1a1a18' }}
                    onMouseEnter={(e) => e.currentTarget.style.background = '#fdf3ee'}
                    onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}>
                    <Download size={13} style={{ color: '#b1ada1' }} /> Download full list
                  </button>
                </div>
              )}
            </div>
          )}
        />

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

            {/* Sync controls */}
            <div className="rounded-xl overflow-hidden" style={{ background: '#fff', border: '1px solid #fae3d4' }}>
              <div className="flex items-center gap-3 px-6 py-4"
                style={{ borderBottom: (scheduleOpen || loading) ? '1px solid #fae3d4' : 'none' }}>
                <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: '#fdf3ee' }}>
                  {loading
                    ? <Loader2 size={15} className="animate-spin" style={{ color: '#c15f3c' }} />
                    : <RefreshCw size={15} style={{ color: '#c15f3c' }} />}
                </div>
                <div className="flex-1">
                  <p className="font-serif font-semibold text-sm" style={{ color: '#1a1a18' }}>Sync Engagements</p>
                  <p className="text-xs" style={{ color: '#b1ada1' }}>
                    {initLoading ? 'Loading…'
                      : loading ? `Running for ${elapsed}s…`
                      : trackedCount === 0
                        ? 'No active posts — check posts in Competitor Management'
                        : `${trackedCount} active post${trackedCount !== 1 ? 's' : ''} · ${lastSynced ? `last synced ${new Date(lastSynced).toLocaleDateString()}` : 'never synced'}`}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <button onClick={syncNow} disabled={loading || trackedCount === 0}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold"
                    style={{
                      background: loading || trackedCount === 0 ? '#fae3d4' : '#c15f3c',
                      color:      loading || trackedCount === 0 ? '#b1ada1' : '#fff',
                      cursor:     loading || trackedCount === 0 ? 'not-allowed' : 'pointer',
                    }}
                    onMouseEnter={(e) => { if (!loading && trackedCount > 0) e.currentTarget.style.background = '#a8512f'; }}
                    onMouseLeave={(e) => { if (!loading && trackedCount > 0) e.currentTarget.style.background = '#c15f3c'; }}>
                    {loading ? <><Loader2 size={14} className="animate-spin" /> Syncing…</> : <><RefreshCw size={14} /> Sync now</>}
                  </button>
                  <button onClick={() => setScheduleOpen((o) => !o)}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium"
                    style={{ background: '#fdf3ee', color: '#c15f3c', border: '1px solid #fae3d4' }}
                    onMouseEnter={(e) => e.currentTarget.style.background = '#fae3d4'}
                    onMouseLeave={(e) => e.currentTarget.style.background = '#fdf3ee'}>
                    <Calendar size={14} /> Schedule
                    {scheduleOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
                </div>
              </div>

              {/* Live progress panel */}
              {loading && (
                <div className="px-6 py-5 space-y-3" style={{ background: '#fdf3ee', borderBottom: '1px solid #fae3d4' }}>
                  <p className="text-xs font-semibold uppercase tracking-wide mb-3" style={{ color: '#b1ada1' }}>
                    {syncStatus === 'Saving to database…' ? 'Saving results' : 'Fetching data in parallel'}
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                  {[
                    { label: 'Reactions', icon: ThumbsUp,      desc: 'Pulling all likes and reactions' },
                    { label: 'Comments',  icon: MessageSquare, desc: 'Pulling all post comments' },
                  ].map(({ label, icon: Icon, desc }) => {
                    const saving = syncStatus === 'Saving to database…';
                    return (
                      <div key={label} className="flex items-center gap-3 px-4 py-3 rounded-xl"
                        style={{ background: '#fff', border: '1px solid #fae3d4' }}>
                        <div className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
                          style={{ background: '#fdf3ee' }}>
                          {saving
                            ? <Icon size={13} style={{ color: '#16a34a' }} />
                            : <Loader2 size={13} className="animate-spin" style={{ color: '#c15f3c' }} />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium" style={{ color: '#1a1a18' }}>{label}</p>
                          <p className="text-xs" style={{ color: '#b1ada1' }}>{saving ? 'Done · saving to database' : desc}</p>
                        </div>
                        <div className="w-2 h-2 rounded-full flex-shrink-0"
                          style={{ background: saving ? '#16a34a' : '#f59e0b',
                            boxShadow: saving ? 'none' : '0 0 0 3px rgba(245,158,11,0.2)',
                            animation: saving ? 'none' : 'pulse 1.5s infinite' }} />
                      </div>
                    );
                  })}
                  </div>
                  <p className="text-xs text-center pt-1" style={{ color: '#b1ada1' }}>
                    This usually takes 1–3 minutes. You can leave this tab open.
                  </p>
                </div>
              )}

              {scheduleOpen && (
                <div className="px-6 py-5 space-y-4" style={{ background: '#fdf3ee', borderBottom: '1px solid #fae3d4' }}>
                  <div className="flex items-center gap-3">
                    <button onClick={() => updateSchedule({ enabled: !schedule.enabled })}
                      className="relative flex-shrink-0"
                      style={{ width: 40, height: 22, borderRadius: 11, background: schedule.enabled ? '#16a34a' : '#d1d5db' }}>
                      <span className="absolute top-0.5 w-[17px] h-[17px] rounded-full bg-white transition-all"
                        style={{ left: schedule.enabled ? '19px' : '3px', boxShadow: '0 1px 3px rgba(0,0,0,.2)' }} />
                    </button>
                    <span className="text-sm font-medium" style={{ color: '#1a1a18' }}>
                      Auto-sync {schedule.enabled ? 'enabled' : 'disabled'}
                    </span>
                  </div>
                  {schedule.enabled && (
                    <div className="flex gap-4 flex-wrap items-end">
                      <div>
                        <p className="text-xs font-medium uppercase tracking-wide mb-1.5" style={{ color: '#b1ada1' }}>Frequency</p>
                        <div className="flex gap-1 p-1 rounded-xl" style={{ background: '#fff', border: '1px solid #fae3d4' }}>
                          {FREQ_OPTIONS.map((f) => (
                            <button key={f} onClick={() => updateSchedule({ frequency: f })}
                              className="px-3 py-1 rounded-lg text-xs font-medium"
                              style={{ background: schedule.frequency === f ? '#c15f3c' : 'transparent', color: schedule.frequency === f ? '#fff' : '#b1ada1' }}>
                              {f}
                            </button>
                          ))}
                        </div>
                      </div>
                      {schedule.frequency !== 'Daily' && (
                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide mb-1.5" style={{ color: '#b1ada1' }}>Day</p>
                          <div className="flex gap-1 p-1 rounded-xl" style={{ background: '#fff', border: '1px solid #fae3d4' }}>
                            {DAYS.map((d, idx) => (
                              <button key={d} onClick={() => updateSchedule({ day: idx })}
                                className="w-8 py-1 rounded-lg text-xs font-medium"
                                style={{ background: schedule.day === idx ? '#c15f3c' : 'transparent', color: schedule.day === idx ? '#fff' : '#b1ada1' }}>
                                {d}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      <div>
                        <p className="text-xs font-medium uppercase tracking-wide mb-1.5" style={{ color: '#b1ada1' }}>
                          <Clock size={10} className="inline mr-1" />Hour
                        </p>
                        <input type="number" min="0" max="23" value={schedule.hour}
                          onChange={(e) => updateSchedule({ hour: Number(e.target.value) })}
                          style={{ ...inputStyle, width: '72px' }} />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {error && (
                <div className="flex items-center gap-2 text-sm px-6 py-3"
                  style={{ borderTop: '1px solid #fae3d4', background: '#fdf3ee', color: '#8f4428' }}>
                  <AlertCircle size={15} /> {error}
                </div>
              )}
            </div>

            {/* ICP Checker */}
            {activeEngagements.length > 0 && (
              <div className="rounded-xl overflow-hidden" style={{ background: '#fff', border: '1px solid #fae3d4' }}>
                <div className="flex items-center gap-3 px-6 py-4"
                  style={{ borderBottom: icpEnabled ? '1px solid #fae3d4' : 'none' }}>
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: '#fdf3ee' }}>
                    <Target size={15} style={{ color: '#c15f3c' }} />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-0.5">
                      <p className="font-serif font-semibold text-sm" style={{ color: '#1a1a18' }}>ICP Checker</p>
                      {icpScheduleDue && !icpChecking && (
                        <span className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium"
                          style={{ background: '#fef3c7', color: '#d97706', border: '1px solid #fde68a' }}>
                          <Clock size={9} /> Scheduled check due
                        </span>
                      )}
                    </div>
                    <p className="text-xs" style={{ color: '#b1ada1' }}>
                      {icpCriteria
                        ? (() => {
                            const criteriaHash = simpleHash(icpCriteria);
                            const total = allGroupedPeople.length;
                            if (icpChecking && icpProgress.total > 0) {
                              const alreadyDone = total - icpProgress.total;
                              const totalChecked = alreadyDone + icpProgress.done;
                              return `${totalChecked}/${total} checked · ${icpMatchCount} ICP match${icpMatchCount !== 1 ? 'es' : ''} so far`;
                            }
                            if (icpChecking) return 'Enriching profiles via Apify…';
                            const checked = allGroupedPeople.filter((p) => icpResults[p.profile_url]?.criteriaHash === criteriaHash).length;
                            if (checked === 0) return 'Identify which engagements match your ideal customer profile';
                            if (checked < total) return `${checked}/${total} checked · ${icpMatchCount} ICP match${icpMatchCount !== 1 ? 'es' : ''} so far — resume to finish`;
                            return `${icpMatchCount} ICP match${icpMatchCount !== 1 ? 'es' : ''} found`;
                          })()
                        : 'Define ICP criteria in Settings first'}
                    </p>
                  </div>
                  <button
                    onClick={() => setIcpEnabled((v) => !v)}
                    className="relative flex-shrink-0"
                    style={{ width: 40, height: 22, borderRadius: 11, background: icpEnabled ? '#c15f3c' : '#d1d5db', border: 'none', cursor: 'pointer' }}>
                    <span className="absolute top-0.5 w-[17px] h-[17px] rounded-full bg-white transition-all"
                      style={{ left: icpEnabled ? '19px' : '3px', boxShadow: '0 1px 3px rgba(0,0,0,.2)' }} />
                  </button>
                </div>

                {icpEnabled && (
                  <div className="px-6 py-5 space-y-4" style={{ background: '#fdf3ee' }}>
                    {!icpCriteria && (
                      <div className="flex items-center gap-2 text-xs px-3 py-2.5 rounded-lg"
                        style={{ background: '#fff', border: '1px solid #fae3d4', color: '#8f4428' }}>
                        <AlertCircle size={13} />
                        Define your ICP criteria in{' '}
                        <Link to="/settings" className="font-semibold underline" style={{ color: '#c15f3c' }}>Settings</Link>{' '}
                        first.
                      </div>
                    )}

                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide mb-2" style={{ color: '#b1ada1' }}>Check mode</p>
                      <div className="flex gap-2">
                        <button
                          onClick={() => setIcpMode('surface')}
                          title="Checks ICP from surface level with available Profile Headline"
                          className="flex-1 px-3 py-2.5 rounded-xl text-sm font-medium text-center"
                          style={{
                            background: icpMode === 'surface' ? '#c15f3c' : '#fff',
                            color:      icpMode === 'surface' ? '#fff' : '#1a1a18',
                            border:     `1px solid ${icpMode === 'surface' ? '#c15f3c' : '#fae3d4'}`,
                            cursor: 'pointer',
                          }}>
                          Surface Check
                        </button>
                        <button
                          onClick={() => setIcpMode('enriched')}
                          title="Scrapes full LinkedIn profile then checks — deeper, uses Apify credits"
                          className="flex-1 px-3 py-2.5 rounded-xl text-sm font-medium text-center"
                          style={{
                            background: icpMode === 'enriched' ? '#c15f3c' : '#fff',
                            color:      icpMode === 'enriched' ? '#fff' : '#1a1a18',
                            border:     `1px solid ${icpMode === 'enriched' ? '#c15f3c' : '#fae3d4'}`,
                            cursor: 'pointer',
                          }}>
                          Enrich & Check
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 flex-wrap">
                      <button
                        onClick={runIcpCheck}
                        disabled={icpChecking || !icpCriteria || allGroupedPeople.length === 0}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold"
                        style={{
                          background: icpChecking || !icpCriteria || allGroupedPeople.length === 0 ? '#fae3d4' : '#c15f3c',
                          color:      icpChecking || !icpCriteria || allGroupedPeople.length === 0 ? '#b1ada1' : '#fff',
                          cursor:     icpChecking || !icpCriteria || allGroupedPeople.length === 0 ? 'not-allowed' : 'pointer',
                          border: 'none',
                        }}
                        onMouseEnter={(e) => { if (!icpChecking && icpCriteria) e.currentTarget.style.background = '#a8512f'; }}
                        onMouseLeave={(e) => { if (!icpChecking && icpCriteria) e.currentTarget.style.background = '#c15f3c'; }}>
                        {icpChecking
                          ? (() => {
                              if (!icpJobId) return <><Loader2 size={14} className="animate-spin" /> Enriching…</>;
                              const alreadyDone = icpProgress.total > 0 ? allGroupedPeople.length - icpProgress.total : 0;
                              const totalChecked = alreadyDone + icpProgress.done;
                              return <><Loader2 size={14} className="animate-spin" /> Checking {totalChecked}/{allGroupedPeople.length}…</>;
                            })()
                          : (() => {
                              const criteriaHash = simpleHash(icpCriteria || '');
                              const checked = allGroupedPeople.filter((p) => icpResults[p.profile_url]?.criteriaHash === criteriaHash).length;
                              const isPartial = checked > 0 && checked < allGroupedPeople.length;
                              return <><Target size={14} /> {isPartial ? 'Resume ICP Check' : 'Run ICP Check'}</>;
                            })()}
                      </button>
                      {icpChecking && !icpJobId && (
                        <button
                          onClick={() => { cancelEnrichRef.current = true; setIcpChecking(false); setIcpError(''); }}
                          className="px-3 py-2 rounded-xl text-sm font-medium"
                          style={{ background: '#fae3d4', color: '#8f4428', border: '1px solid #f5c4a4', cursor: 'pointer' }}
                          onMouseEnter={(e) => e.currentTarget.style.background = '#f5c4a4'}
                          onMouseLeave={(e) => e.currentTarget.style.background = '#fae3d4'}>
                          Stop
                        </button>
                      )}
                      {icpChecking && icpJobId && (
                        <button
                          disabled={icpStopping}
                          onClick={() => { setIcpStopping(true); icpApi.stopJob(icpJobId); }}
                          className="px-3 py-2 rounded-xl text-sm font-medium"
                          style={{ background: '#fae3d4', color: '#8f4428', border: '1px solid #f5c4a4', cursor: icpStopping ? 'not-allowed' : 'pointer', opacity: icpStopping ? 0.7 : 1 }}
                          onMouseEnter={(e) => { if (!icpStopping) e.currentTarget.style.background = '#f5c4a4'; }}
                          onMouseLeave={(e) => { if (!icpStopping) e.currentTarget.style.background = '#fae3d4'; }}>
                          {icpStopping ? 'Stopping…' : 'Stop'}
                        </button>
                      )}
                    </div>

                    {icpChecking && icpProgress.total > 0 && (
                      <div>
                        {(() => {
                          const alreadyDone = allGroupedPeople.length - icpProgress.total;
                          const totalChecked = alreadyDone + icpProgress.done;
                          const pct = (totalChecked / allGroupedPeople.length) * 100;
                          return (
                            <>
                              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: '#fae3d4' }}>
                                <div className="h-full rounded-full transition-all duration-300"
                                  style={{ width: `${pct}%`, background: '#c15f3c' }} />
                              </div>
                              <p className="text-xs mt-1.5" style={{ color: '#b1ada1' }}>
                                Checking {totalChecked} of {allGroupedPeople.length} people…
                              </p>
                            </>
                          );
                        })()}
                      </div>
                    )}

                    {icpError && (
                      <p className="text-xs" style={{ color: '#ef4444' }}>{icpError}</p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Empty state */}
            {!initLoading && trackedCount === 0 && (
              <div className="rounded-xl p-16 text-center" style={{ background: '#fff', border: '1px solid #fae3d4' }}>
                <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4" style={{ background: '#fdf3ee' }}>
                  <Zap size={24} style={{ color: '#c15f3c' }} strokeWidth={1.5} />
                </div>
                <p className="font-serif text-base font-semibold mb-2" style={{ color: '#1a1a18' }}>No posts being tracked</p>
                <p className="text-sm mb-5" style={{ color: '#b1ada1' }}>
                  Add competitors and check posts in Competitor Management to start tracking engagements.
                </p>
                <Link to="/intelligence"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium"
                  style={{ background: '#c15f3c', color: '#fff' }}>
                  <Zap size={15} /> Competitor Management
                </Link>
              </div>
            )}

            {/* Results */}
            {activeEngagements.length > 0 && (
              <>
                <div className="grid grid-cols-3 gap-4">
                  {[
                    { icon: ThumbsUp,      label: 'Reactions',    value: reactions.length, color: '#c15f3c' },
                    { icon: MessageSquare, label: 'Comments',     value: comments.length,  color: '#8f4428' },
                    { icon: Users,         label: 'Unique People',value: unique,           color: '#d07550' },
                  ].map(({ icon: Icon, label, value, color }) => (
                    <div key={label} className="rounded-xl px-5 py-4 flex items-center gap-3"
                      style={{ background: '#fff', border: '1px solid #fae3d4' }}>
                      <div className="w-9 h-9 rounded-lg flex items-center justify-center" style={{ background: '#fdf3ee' }}>
                        <Icon size={16} style={{ color }} />
                      </div>
                      <div>
                        <p className="font-serif text-xl font-semibold leading-none" style={{ color: '#1a1a18' }}>{value}</p>
                        <p className="text-xs mt-0.5" style={{ color: '#b1ada1' }}>{label}</p>
                      </div>
                    </div>
                  ))}
                </div>

                {activePosts.length > 1 && (
                  <div className="flex gap-2 flex-wrap items-center">
                    <button
                      onClick={() => setSelectedPostId(null)}
                      className="px-3 py-1.5 rounded-full text-xs font-medium flex-shrink-0"
                      style={{
                        background: selectedPostId === null ? '#c15f3c' : '#fff',
                        color:      selectedPostId === null ? '#fff' : '#b1ada1',
                        border:     `1px solid ${selectedPostId === null ? '#c15f3c' : '#fae3d4'}`,
                      }}>
                      All posts
                    </button>
                    {activePosts.map((p, i) => {
                      const isActive = selectedPostId === p.id;
                      const label = p.text ? p.text.slice(0, 38) + (p.text.length > 38 ? '…' : '') : `Post ${i + 1}`;
                      return (
                        <button
                          key={p.id}
                          onClick={() => setSelectedPostId(isActive ? null : p.id)}
                          className="px-3 py-1.5 rounded-full text-xs font-medium max-w-[200px] truncate"
                          style={{
                            background: isActive ? '#8f4428' : '#fdf3ee',
                            color:      isActive ? '#fff' : '#8f4428',
                            border:     `1px solid ${isActive ? '#8f4428' : '#fae3d4'}`,
                          }}
                          title={p.text || p.url}>
                          {label}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex gap-3 flex-wrap items-center">
                  <div className="flex items-center gap-2 flex-1 min-w-48 px-4 py-2.5 rounded-xl"
                    style={{ background: '#fff', border: '1px solid #fae3d4' }}>
                    <Search size={15} style={{ color: '#b1ada1' }} />
                    <input value={search} onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search by name or title…"
                      className="flex-1 text-sm bg-transparent outline-none" style={{ color: '#1a1a18' }} />
                  </div>
                  <div className="flex items-center gap-1 p-1 rounded-xl"
                    style={{ background: '#fff', border: '1px solid #fae3d4' }}>
                    {['All', 'Reactions', 'Comments'].map((f) => (
                      <button key={f} onClick={() => { setKindFilter(f); setReactionFilter('All'); }}
                        className="px-3 py-1.5 rounded-lg text-sm font-medium"
                        style={{ background: kindFilter === f ? '#c15f3c' : 'transparent', color: kindFilter === f ? '#fff' : '#b1ada1' }}>
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                {kindFilter === 'Reactions' && reactionTypes.length > 1 && (
                  <div className="flex gap-2 flex-wrap">
                    {['All', ...reactionTypes].map((rt) => {
                      const c = REACTION_COLORS[rt] ?? { bg: '#fdf3ee', color: '#c15f3c' };
                      const active = reactionFilter === rt;
                      return (
                        <button key={rt} onClick={() => setReactionFilter(rt)}
                          className="px-3 py-1 rounded-full text-xs font-medium"
                          style={{ background: active ? c.color : c.bg, color: active ? '#fff' : c.color, border: `1px solid ${c.color}22` }}>
                          {rt === 'All' ? 'All reactions' : (REACTION_LABELS[rt] ?? rt)}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="rounded-xl overflow-hidden" style={{ background: '#fff', border: '1px solid #fae3d4' }}>
                  <div className="px-6 py-2.5 text-xs font-medium uppercase tracking-wide"
                    style={{ background: '#fdf3ee', color: '#b1ada1', borderBottom: '1px solid #fae3d4' }}>
                    {groupedPeople.length} {groupedPeople.length === 1 ? 'person' : 'people'}
                  </div>
                  {groupedPeople.length === 0 ? (
                    <div className="py-12 text-center">
                      <BarChart2 size={28} className="mx-auto mb-3" style={{ color: '#f5c4a4' }} />
                      <p className="text-sm" style={{ color: '#b1ada1' }}>No results match your filters.</p>
                    </div>
                  ) : groupedPeople.map((person, i) => {
                    const icp = icpResults[person.profile_url];
                    return (
                      <div key={person.key}
                        className="flex items-start gap-4 px-6 py-4 transition-colors"
                        style={{ borderBottom: i < groupedPeople.length - 1 ? '1px solid #fdf3ee' : 'none' }}
                        onMouseEnter={(e) => e.currentTarget.style.background = '#fdf3ee'}
                        onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}>
                        {person.avatar ? (
                          <img src={person.avatar} alt="" className="w-10 h-10 rounded-full object-cover flex-shrink-0"
                            style={{ border: '2px solid #fae3d4' }} />
                        ) : (
                          <div className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0"
                            style={{ background: '#fdf3ee', border: '1px solid #fae3d4' }}>
                            <User size={16} style={{ color: '#b1ada1' }} />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                            <span className="text-sm font-semibold" style={{ color: '#1a1a18' }}>{person.name}</span>
                            {icp?.match && (
                              <span
                                title={icp.reason}
                                className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium flex-shrink-0"
                                style={{ background: '#dcfce7', color: '#16a34a', border: '1px solid #bbf7d0' }}>
                                <CheckCircle size={9} /> ICP Match
                              </span>
                            )}
                            {[...new Map(person.reactions.map((r) => [r.reaction_type, r])).values()].map((r) => {
                              const c = REACTION_COLORS[r.reaction_type] ?? { bg: '#fdf3ee', color: '#c15f3c' };
                              return (
                                <span key={r.reaction_type} className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium flex-shrink-0"
                                  style={{ background: c.bg, color: c.color }}>
                                  {(() => { const Icon = REACTION_ICONS[r.reaction_type] ?? ThumbsUp; return <Icon size={9} />; })()}{r.action}
                                </span>
                              );
                            })}
                            {person.comments.length > 0 && (
                              <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium flex-shrink-0"
                                style={{ background: '#fae3d4', color: '#8f4428' }}>
                                <MessageSquare size={9} />Commented
                              </span>
                            )}
                          </div>
                          {person.occupation && person.occupation !== '—' && (
                            <p className="text-xs mb-1" style={{ color: '#b1ada1' }}>{person.occupation}</p>
                          )}
                          {person.comments.map((c, ci) => (
                            <p key={ci} className="text-xs italic mt-1 line-clamp-2" style={{ color: '#b1ada1' }}>"{c.comment}"</p>
                          ))}
                          {person.profile_url && (
                            <a href={person.profile_url} target="_blank" rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs hover:underline mt-1" style={{ color: '#c15f3c' }}>
                              LinkedIn <ExternalLink size={10} />
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {trackedCount > 0 && activeEngagements.length === 0 && !loading && !initLoading && (
              <div className="rounded-xl p-14 text-center" style={{ background: '#fff', border: '1px solid #fae3d4' }}>
                <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4" style={{ background: '#fdf3ee' }}>
                  <Users size={22} style={{ color: '#c15f3c' }} strokeWidth={1.5} />
                </div>
                <p className="font-serif text-base font-semibold mb-1" style={{ color: '#1a1a18' }}>
                  {trackedCount} post{trackedCount !== 1 ? 's' : ''} ready to sync
                </p>
                <p className="text-sm" style={{ color: '#b1ada1' }}>Click "Sync now" to fetch reactions and comments.</p>
              </div>
            )}

          </div>
        </main>
      </div>
    </div>
  );
}
