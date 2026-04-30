import { useState, useCallback, useEffect, useRef } from 'react';
import { Loader2, AlertCircle, RefreshCw, Calendar, Clock, CheckSquare, Square, X } from 'lucide-react';
import { trackedPostsApi, runPostScrape, scheduleApi } from '../services/api';

const INTERVALS = { daily: 86_400_000, weekly: 604_800_000, biweekly: 1_209_600_000 };
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const TYPE_COLORS = {
  video:    { bg: '#fdf3ee', color: '#d07550', label: 'Video' },
  document: { bg: '#fae3d4', color: '#c15f3c', label: 'Doc' },
  image:    { bg: '#fae3d4', color: '#8f4428', label: 'Image' },
  text:     { bg: '#f4f3ee', color: '#b1ada1', label: 'Text' },
};

function formatRelative(ts) {
  if (!ts) return '—';
  const diff = Date.now() - ts;
  const h = Math.floor(diff / 3_600_000);
  const d = Math.floor(diff / 86_400_000);
  const w = Math.floor(d / 7);
  if (h < 24) return `${h}h ago`;
  if (d < 7)  return `${d}d ago`;
  if (w < 5)  return `${w}w ago`;
  return new Date(ts).toLocaleDateString();
}

function nextRunLabel(s) {
  const iv = INTERVALS[s.frequency];
  if (!iv) return null;
  const next = (s.lastRun || 0) + iv;
  if (next <= Date.now()) return 'overdue';
  const diff = next - Date.now();
  const h = Math.floor(diff / 3_600_000);
  const d = Math.floor(diff / 86_400_000);
  return h < 24 ? `in ${h}h` : `in ${d}d`;
}

const inputBase = {
  background: '#f4f3ee',
  border: '1px solid #fae3d4',
  borderRadius: '10px',
  color: '#1a1a18',
  fontSize: '14px',
  outline: 'none',
  fontFamily: 'inherit',
};

function Select({ style, ...props }) {
  return (
    <select
      {...props}
      style={{ ...inputBase, padding: '8px 12px', cursor: 'pointer', ...style }}
    />
  );
}

const DEFAULT_SCHEDULE = { frequency: 'weekly', dayOfWeek: 1, hour: 9, enabled: false, lastRun: 0 };

export default function PostURLFinder({ targetUrls = [], onScrapeDone, autoRun }) {
  const [filterDays,   setFilterDays]   = useState(14);
  const [postTypes,    setPostTypes]    = useState([]);
  const [maxPosts,     setMaxPosts]     = useState(10);
  const [loading,      setLoading]      = useState(false);
  const [error,        setError]        = useState('');

  const [rawPosts,     setRawPosts]     = useState(null);
  const [existingUrls, setExistingUrls] = useState(new Set());
  const [selected,     setSelected]     = useState(new Set());
  const [adding,       setAdding]       = useState(false);
  const [addedCount,   setAddedCount]   = useState(null);

  const [schedule,        setSchedule]        = useState(DEFAULT_SCHEDULE);
  const [scheduleLoading, setScheduleLoading] = useState(true);

  const saveTimer = useRef(null);

  // Load schedule from Supabase on mount
  useEffect(() => {
    scheduleApi.get().then((s) => {
      setSchedule({
        frequency: s.frequency,
        dayOfWeek: s.day_of_week,
        hour:      s.hour,
        enabled:   s.enabled,
        lastRun:   s.last_run ? new Date(s.last_run).getTime() : 0,
      });
      setScheduleLoading(false);
    });
  }, []);

  // Debounced persist — fires 600ms after last change
  const persistSchedule = useCallback((updated) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => scheduleApi.set(updated), 600);
  }, []);

  const updateSchedule = useCallback((patch) => {
    setSchedule((prev) => {
      const updated = { ...prev, ...patch };
      persistSchedule(updated);
      return updated;
    });
  }, [persistSchedule]);

  const filteredPosts = rawPosts
    ? rawPosts.filter((p) => postTypes.length === 0 || postTypes.includes(p.type))
    : null;

  const runScraper = useCallback(async () => {
    if (!targetUrls.length) { setError('Select at least one profile above.'); return; }
    setError(''); setLoading(true); setRawPosts(null); setAddedCount(null);
    try {
      const posts = await runPostScrape(targetUrls, { maxPosts, filterDays });
      const tracked = await trackedPostsApi.list();
      const existingSet = new Set(tracked.map((p) => p.url));
      setRawPosts(posts);
      setExistingUrls(existingSet);
      setSelected(new Set(posts.filter((p) => !existingSet.has(p.url)).map((p) => p.url)));

      const updated = { ...schedule, lastRun: Date.now() };
      setSchedule(updated);
      scheduleApi.set(updated); // immediate, not debounced — it's a run event
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }, [targetUrls, maxPosts, filterDays, schedule]);

  useEffect(() => { if (autoRun && targetUrls.length > 0) runScraper(); }, []); // eslint-disable-line

  const toggleType = (t) =>
    setPostTypes((prev) => t === 'all' ? [] : prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]);

  const handleAddPosts = async () => {
    if (!filteredPosts) return;
    setAdding(true);
    try {
      const newPosts = filteredPosts.filter((p) => selected.has(p.url) && !existingUrls.has(p.url));
      if (newPosts.length > 0) {
        await trackedPostsApi.merge(newPosts);
        onScrapeDone?.(newPosts.map((p) => p.url));
      }
      setAddedCount(newPosts.length);
      setRawPosts(null);
    } finally {
      setAdding(false);
    }
  };

  const allNewSelected = filteredPosts
    ? filteredPosts.filter((p) => !existingUrls.has(p.url)).every((p) => selected.has(p.url))
    : false;

  const toggleSelectAll = () => {
    if (!filteredPosts) return;
    const newPosts = filteredPosts.filter((p) => !existingUrls.has(p.url));
    if (allNewSelected) {
      setSelected((prev) => { const n = new Set(prev); newPosts.forEach((p) => n.delete(p.url)); return n; });
    } else {
      setSelected((prev) => new Set([...prev, ...newPosts.map((p) => p.url)]));
    }
  };

  const togglePost = (url) =>
    setSelected((prev) => { const n = new Set(prev); n.has(url) ? n.delete(url) : n.add(url); return n; });

  const newSelectedCount = filteredPosts
    ? filteredPosts.filter((p) => selected.has(p.url) && !existingUrls.has(p.url)).length
    : 0;

  const canRun = targetUrls.length > 0;

  return (
    <div className="rounded-xl overflow-hidden" style={{ background: '#fff', border: '1px solid #fae3d4' }}>

      {/* Panel header */}
      <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: '1px solid #fae3d4' }}>
        <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: '#fdf3ee' }}>
          <RefreshCw size={15} style={{ color: '#c15f3c' }} />
        </div>
        <div>
          <p className="font-serif font-semibold text-sm" style={{ color: '#1a1a18' }}>Post Finder</p>
          <p className="text-xs" style={{ color: '#b1ada1' }}>Scrape recent posts from selected profiles</p>
        </div>
        <div
          className="ml-auto flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium"
          style={canRun
            ? { background: '#fdf3ee', color: '#c15f3c', border: '1px solid #fae3d4' }
            : { background: '#f4f3ee', color: '#b1ada1', border: '1px solid #fae3d4' }}
        >
          {canRun ? `${targetUrls.length} profile${targetUrls.length > 1 ? 's' : ''} selected` : 'No profiles selected'}
        </div>
      </div>

      <div className="p-6 space-y-6">

        {/* Filters row */}
        <div className="flex flex-wrap gap-6 items-start">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: '#b1ada1' }}>Lookback</p>
            <div className="flex gap-1.5">
              {[7, 14, 30, 60].map((d) => (
                <button key={d} onClick={() => setFilterDays(d)}
                  className="px-3 py-1.5 rounded-lg text-sm font-medium transition-all"
                  style={{ background: filterDays === d ? '#c15f3c' : '#f4f3ee', color: filterDays === d ? '#fff' : '#b1ada1' }}
                  onMouseEnter={(e) => { if (filterDays !== d) e.currentTarget.style.color = '#1a1a18'; }}
                  onMouseLeave={(e) => { if (filterDays !== d) e.currentTarget.style.color = '#b1ada1'; }}>
                  {d}d
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: '#b1ada1' }}>Post type</p>
            <div className="flex gap-1.5 flex-wrap">
              {['all', 'video', 'document', 'image', 'text'].map((t) => {
                const active = t === 'all' ? postTypes.length === 0 : postTypes.includes(t);
                return (
                  <button key={t} onClick={() => toggleType(t)}
                    className="px-3 py-1.5 rounded-lg text-sm font-medium capitalize transition-all"
                    style={{ background: active ? '#c15f3c' : '#f4f3ee', color: active ? '#fff' : '#b1ada1' }}
                    onMouseEnter={(e) => { if (!active) e.currentTarget.style.color = '#1a1a18'; }}
                    onMouseLeave={(e) => { if (!active) e.currentTarget.style.color = '#b1ada1'; }}>
                    {t}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: '#b1ada1' }}>Max posts</p>
            <input type="number" min="1" max="100" value={maxPosts}
              onChange={(e) => setMaxPosts(Number(e.target.value))}
              style={{ ...inputBase, width: '80px', padding: '6px 12px' }} />
          </div>
        </div>

        {/* Schedule */}
        <div className="rounded-xl p-4 space-y-3" style={{ background: '#fdf3ee', border: '1px solid #fae3d4' }}>
          <div className="flex items-center gap-2">
            <Calendar size={14} style={{ color: schedule.enabled ? '#16a34a' : '#b1ada1' }} />
            <p className="text-sm font-semibold" style={{ color: '#1a1a18' }}>Auto-schedule</p>
            <p className="text-xs ml-1" style={{ color: '#b1ada1' }}>Runs automatically on a server cron — no tab needed</p>
            <button
              type="button"
              onClick={() => updateSchedule({ enabled: !schedule.enabled })}
              disabled={scheduleLoading}
              className="ml-auto flex items-center gap-2 text-xs font-medium"
              style={{ color: schedule.enabled ? '#16a34a' : '#b1ada1' }}
            >
              <span className="relative inline-flex items-center rounded-full"
                style={{ width: '36px', height: '20px', background: schedule.enabled ? '#16a34a' : '#d1d5db', transition: 'background 0.2s' }}>
                <span className="absolute rounded-full bg-white"
                  style={{ width: '14px', height: '14px', left: schedule.enabled ? '19px' : '3px', transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)' }} />
              </span>
              {scheduleLoading ? '…' : schedule.enabled ? 'On' : 'Off'}
            </button>
          </div>

          {schedule.enabled && (
            <div className="flex flex-wrap gap-3 items-end">
              <div>
                <p className="text-xs mb-1" style={{ color: '#b1ada1' }}>Frequency</p>
                <Select value={schedule.frequency}
                  onChange={(e) => updateSchedule({ frequency: e.target.value })}>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="biweekly">Bi-weekly</option>
                </Select>
              </div>
              {schedule.frequency !== 'daily' && (
                <div>
                  <p className="text-xs mb-1" style={{ color: '#b1ada1' }}>Day</p>
                  <Select value={schedule.dayOfWeek ?? 1}
                    onChange={(e) => updateSchedule({ dayOfWeek: Number(e.target.value) })}>
                    {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
                  </Select>
                </div>
              )}
              <div>
                <p className="text-xs mb-1" style={{ color: '#b1ada1' }}>Hour (CT)</p>
                <Select value={schedule.hour ?? 9}
                  onChange={(e) => updateSchedule({ hour: Number(e.target.value) })}>
                  {Array.from({ length: 24 }, (_, i) => (
                    <option key={i} value={i}>{i === 0 ? '12am' : i < 12 ? `${i}am` : i === 12 ? '12pm' : `${i - 12}pm`}</option>
                  ))}
                </Select>
              </div>
            </div>
          )}

          {schedule.enabled && schedule.lastRun > 0 && (
            <div className="flex items-center gap-2 text-xs" style={{ color: '#b1ada1' }}>
              <Clock size={12} />
              {`Last run: ${formatRelative(schedule.lastRun)}`}
              <span style={{ color: '#16a34a' }}>· Next {nextRunLabel(schedule)}</span>
            </div>
          )}
        </div>

        {/* Error */}
        {error && (
          <div className="flex items-center gap-2 text-sm px-4 py-3 rounded-xl"
            style={{ background: '#fdf3ee', color: '#8f4428', border: '1px solid #f5c4a4' }}>
            <AlertCircle size={15} /> {error}
          </div>
        )}

        {/* CTA */}
        <button onClick={runScraper} disabled={loading || !canRun}
          className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold transition-all"
          style={{
            background: loading || !canRun ? '#fae3d4' : '#c15f3c',
            color:      loading || !canRun ? '#b1ada1' : '#fff',
            cursor:     loading || !canRun ? 'not-allowed' : 'pointer',
          }}
          onMouseEnter={(e) => { if (!loading && canRun) e.currentTarget.style.background = '#a8512f'; }}
          onMouseLeave={(e) => { if (!loading && canRun) e.currentTarget.style.background = '#c15f3c'; }}>
          {loading
            ? <><Loader2 size={16} className="animate-spin" /> Scraping LinkedIn… up to 2 minutes</>
            : !canRun ? 'Select profiles above to find posts'
            : rawPosts !== null ? 'Re-scrape' : 'Find Posts'}
        </button>

        {/* Success message after adding */}
        {addedCount !== null && rawPosts === null && (
          <div className="flex items-center gap-2 text-sm px-4 py-3 rounded-xl"
            style={{ background: '#f0fdf4', color: '#15803d', border: '1px solid #bbf7d0' }}>
            {addedCount > 0
              ? `${addedCount} new post${addedCount !== 1 ? 's' : ''} added to Post Tracking.`
              : 'No new posts to add — all selected posts are already tracked.'}
          </div>
        )}
      </div>

      {/* Post selection panel */}
      {filteredPosts !== null && (
        <div style={{ borderTop: '1px solid #fae3d4' }}>
          <div className="flex items-center gap-3 px-6 py-3 cursor-pointer select-none"
            style={{ background: '#fdf3ee', borderBottom: '1px solid #fae3d4' }}
            onClick={toggleSelectAll}>
            {allNewSelected
              ? <CheckSquare size={15} style={{ color: '#c15f3c', flexShrink: 0 }} />
              : <Square size={15} style={{ color: '#b1ada1', flexShrink: 0 }} />}
            <span className="text-xs font-medium flex-1" style={{ color: '#1a1a18' }}>
              {allNewSelected ? 'Deselect all new' : 'Select all new'} · {filteredPosts.length} post{filteredPosts.length !== 1 ? 's' : ''} found
            </span>
            <button type="button"
              onClick={(e) => { e.stopPropagation(); setRawPosts(null); setAddedCount(null); }}
              className="p-1 rounded" style={{ color: '#b1ada1' }}
              onMouseEnter={(e) => e.currentTarget.style.color = '#1a1a18'}
              onMouseLeave={(e) => e.currentTarget.style.color = '#b1ada1'}>
              <X size={14} />
            </button>
          </div>

          <div style={{ maxHeight: '320px', overflowY: 'auto' }}>
            {filteredPosts.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-sm" style={{ color: '#b1ada1' }}>No posts found matching your filters.</p>
              </div>
            ) : filteredPosts.map((p, i) => {
              const isExisting = existingUrls.has(p.url);
              const isSelected = selected.has(p.url);
              const meta       = TYPE_COLORS[p.type] ?? TYPE_COLORS.text;
              return (
                <div key={p.url}
                  className="flex items-start gap-3 px-6 py-3 cursor-pointer"
                  style={{
                    borderBottom: i < filteredPosts.length - 1 ? '1px solid #fdf3ee' : 'none',
                    background: isSelected && !isExisting ? '#fdf3ee' : 'transparent',
                    opacity: isExisting ? 0.65 : 1,
                  }}
                  onClick={() => { if (!isExisting) togglePost(p.url); }}
                  onMouseEnter={(e) => { if (!isExisting && !isSelected) e.currentTarget.style.background = '#fdf3ee'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = isSelected && !isExisting ? '#fdf3ee' : 'transparent'; }}>
                  {isExisting
                    ? <Square size={14} style={{ color: '#d1d5db', flexShrink: 0, marginTop: 2 }} />
                    : isSelected
                      ? <CheckSquare size={14} style={{ color: '#c15f3c', flexShrink: 0, marginTop: 2 }} />
                      : <Square size={14} style={{ color: '#b1ada1', flexShrink: 0, marginTop: 2 }} />}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium flex-shrink-0"
                        style={{ background: meta.bg, color: meta.color }}>{meta.label}</span>
                      <span className="text-sm font-medium truncate" style={{ color: '#1a1a18' }}>{p.author || '—'}</span>
                      {isExisting && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium flex-shrink-0"
                          style={{ background: '#f4f3ee', color: '#b1ada1' }}>Already tracked</span>
                      )}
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

          <div className="flex items-center justify-between px-6 py-3"
            style={{ borderTop: '1px solid #fae3d4', background: '#fdf3ee' }}>
            <p className="text-xs" style={{ color: '#b1ada1' }}>
              {newSelectedCount} new post{newSelectedCount !== 1 ? 's' : ''} selected
              {filteredPosts.filter((p) => existingUrls.has(p.url)).length > 0 &&
                ` · ${filteredPosts.filter((p) => existingUrls.has(p.url)).length} already tracked`}
            </p>
            <button onClick={handleAddPosts}
              disabled={adding || newSelectedCount === 0}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold"
              style={{
                background: adding || newSelectedCount === 0 ? '#fae3d4' : '#c15f3c',
                color:      adding || newSelectedCount === 0 ? '#b1ada1' : '#fff',
                cursor:     adding || newSelectedCount === 0 ? 'not-allowed' : 'pointer',
              }}
              onMouseEnter={(e) => { if (!adding && newSelectedCount > 0) e.currentTarget.style.background = '#a8512f'; }}
              onMouseLeave={(e) => { if (!adding && newSelectedCount > 0) e.currentTarget.style.background = '#c15f3c'; }}>
              {adding
                ? <><Loader2 size={14} className="animate-spin" /> Adding…</>
                : newSelectedCount === 0 ? 'No new posts selected'
                : `Add ${newSelectedCount} post${newSelectedCount !== 1 ? 's' : ''} →`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
