import { supabase } from '../lib/supabase';

// ── Helpers ──────────────────────────────────────────────────────────────────

export function urlToPostId(url) {
  let h = 0;
  for (let i = 0; i < url.length; i++) h = (Math.imul(31, h) + url.charCodeAt(i)) | 0;
  return 'p' + Math.abs(h).toString(36);
}

async function getUserId() {
  const { data: { user } } = await supabase.auth.getUser();
  return user?.id ?? null;
}

async function authHeaders() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Not authenticated. Please sign in again.');
  return { Authorization: `Bearer ${session.access_token}` };
}

const REACTION_LABELS = {
  LIKE: 'Liked', EMPATHY: 'Empathized', PRAISE: 'Celebrated',
  APPRECIATION: 'Appreciated', INTEREST: 'Curious', ENTERTAINMENT: 'Funny',
};

// ── Apify proxy (calls go through Edge Function — key never in browser) ───────

const REACTIONS_ACTOR = 'S6mgSO5lezSZKi0zN';
const COMMENTS_ACTOR  = 'ZI6ykbLlGS3APaPE8';

async function apifyInvoke(body) {
  const headers = await authHeaders();
  const { data, error } = await supabase.functions.invoke('apify-proxy', { body, headers });
  if (error) throw new Error(error.message);
  if (data?.error) throw new Error(data.error);
  return data;
}

async function runActorAsync(actorId, input) {
  // Start the run
  const startData = await apifyInvoke({ action: 'start-run', actorId, input });
  const run = startData.data; // Apify wraps in { data: { id, ... } }

  const started = Date.now();
  while (true) {
    if (Date.now() - started > 30 * 60 * 1000) throw new Error(`Apify run timed out (${actorId})`);
    await new Promise((r) => setTimeout(r, 5000));
    const pollData = await apifyInvoke({ action: 'check-run', runId: run.id });
    const info = pollData.data;
    if (info.status === 'SUCCEEDED') {
      let allItems = [], offset = 0;
      while (true) {
        const items = await apifyInvoke({ action: 'fetch-dataset', datasetId: info.defaultDatasetId, offset, limit: 250000 });
        allItems = allItems.concat(items);
        if (items.length < 250000) break;
        offset += 250000;
      }
      return allItems;
    }
    if (['FAILED', 'ABORTED', 'TIMED-OUT'].includes(info.status)) throw new Error(`Apify run ${info.status}`);
  }
}

function normalizeReactions(items, urlToIdMap) {
  return items
    .filter((item) => item.actor?.name)
    .map((item) => ({
      post_id:       urlToIdMap[item.query?.post] ?? null,
      post_url:      item.query?.post ?? null,
      name:          item.actor.name,
      occupation:    item.actor.position ?? '—',
      action:        REACTION_LABELS[item.reactionType] ?? item.reactionType ?? 'Reacted',
      reaction_type: item.reactionType ?? 'LIKE',
      comment:       null,
      profile_url:   item.actor.linkedinUrl ?? '',
      avatar:        item.actor.pictureUrl ?? item.actor.picture?.url ?? null,
      kind:          'reaction',
    }));
}

function normalizeComments(items, urlToIdMap) {
  return items
    .filter((item) => item.actor?.name)
    .map((item) => ({
      post_id:       urlToIdMap[item.query?.post] ?? null,
      post_url:      item.query?.post ?? null,
      name:          item.actor.name,
      occupation:    item.actor.position ?? '—',
      action:        'Commented',
      reaction_type: 'Commented',
      comment:       item.commentary ?? '',
      profile_url:   item.actor.linkedinUrl ?? '',
      avatar:        item.actor.pictureUrl ?? item.actor.picture?.url ?? null,
      kind:          'comment',
    }));
}

export async function runEngagementScraper(urls, urlToIdMap, onStatus) {
  const userId  = await getUserId();
  const started = Date.now();
  const tick    = setInterval(() => onStatus?.(`Running… ${Math.round((Date.now() - started) / 1000)}s`), 5000);
  try {
    const [reactionItems, commentItems] = await Promise.all([
      runActorAsync(REACTIONS_ACTOR, { posts: urls, maxItems: 500, profileScraperMode: 'short' }),
      runActorAsync(COMMENTS_ACTOR,  { posts: urls, maxItems: 500, scrapeReplies: false, profileScraperMode: 'short' }),
    ]);
    onStatus?.('Saving to database…');
    const rows = [...normalizeReactions(reactionItems, urlToIdMap), ...normalizeComments(commentItems, urlToIdMap)];
    return userId ? rows.map((r) => ({ ...r, user_id: userId })) : rows;
  } finally {
    clearInterval(tick);
  }
}

// Post scraper — proxied through Edge Function
export async function runPostScrape(profileUrls, { maxPosts = 50, filterDays = 30 } = {}) {
  const targetUrls = Array.isArray(profileUrls) ? profileUrls : [profileUrls];
  const data = await apifyInvoke({ action: 'scrape-posts', targetUrls, maxPosts });
  const cutoff = Date.now() - filterDays * 86_400_000;
  return (Array.isArray(data) ? data : [])
    .filter((p) => { const ts = p.postedAt?.timestamp ?? 0; return !ts || ts > cutoff; })
    .filter((p) => p.linkedinUrl)
    .map((p) => ({
      url:    p.linkedinUrl,
      author: p.author?.name ?? p.authorName ?? '',
      text:   (p.text || '').slice(0, 120),
      type:   p.postVideo ? 'video' : p.document ? 'document' : p.postImages?.length ? 'image' : 'text',
    }));
}

// ── Competitors ───────────────────────────────────────────────────────────────

export const competitorsApi = {
  list: async () => {
    const { data } = await supabase.from('competitors').select('*').eq('archived', false).order('created_at');
    return data ?? [];
  },
  add: async (url, name) => {
    const userId = await getUserId();
    const item = {
      id: Date.now(),
      url,
      name: name || url,
      type: url.includes('/company') ? 'company' : 'person',
      initialized: false,
      archived: false,
      user_id: userId,
    };
    await supabase.from('competitors').insert(item);
    return item;
  },
  setInitialized: async (id) => {
    await supabase.from('competitors').update({ initialized: true }).eq('id', id);
  },
  archive: async (id) => {
    await supabase.from('competitors').update({ archived: true }).eq('id', id);
  },
  listArchived: async () => {
    const { data } = await supabase.from('competitors').select('*').eq('archived', true).order('created_at');
    return data ?? [];
  },
  delete: async (id) => {
    await supabase.from('competitors').delete().eq('id', id);
  },
};

// ── Tracked Posts ─────────────────────────────────────────────────────────────

export const trackedPostsApi = {
  list: async () => {
    const { data } = await supabase.from('tracked_posts').select('*').order('tracked_at', { ascending: false });
    return data ?? [];
  },
  merge: async (newPosts, competitorId) => {
    const userId = await getUserId();
    const rows = newPosts
      .filter((p) => p.url)
      .map((p) => ({
        id:       urlToPostId(p.url),
        url:      p.url,
        author:   p.author ?? null,
        text:     p.text ?? null,
        type:     p.type ?? 'text',
        tracked:  p.tracked !== false,
        user_id:  userId,
        ...(competitorId != null ? { competitor_id: competitorId } : {}),
      }));
    if (!rows.length) return;
    await supabase.from('tracked_posts').upsert(rows, { onConflict: 'url', ignoreDuplicates: true });
  },
  setTracked: async (url, tracked) => {
    await supabase.from('tracked_posts').update({ tracked }).eq('url', url);
  },
  getByCompetitor: async (competitorId) => {
    const { data } = await supabase.from('tracked_posts').select('id, url').eq('competitor_id', competitorId).eq('tracked', true);
    return data ?? [];
  },
  getAllByCompetitor: async (competitorId) => {
    const { data } = await supabase.from('tracked_posts').select('id').eq('competitor_id', competitorId);
    return data ?? [];
  },
  archiveByCompetitor: async (competitorId) => {
    await supabase.from('tracked_posts').update({ tracked: false }).eq('competitor_id', competitorId);
  },
  deleteByCompetitor: async (competitorId) => {
    await supabase.from('tracked_posts').delete().eq('competitor_id', competitorId);
  },
  remove: async (url) => {
    await supabase.from('tracked_posts').delete().eq('url', url);
  },
};

// ── Engagements ───────────────────────────────────────────────────────────────

export const engagementsApi = {
  list: async () => {
    const { data } = await supabase.from('engagements').select('*').order('synced_at', { ascending: false });
    return data ?? [];
  },
  deleteByPostIds: async (postIds) => {
    if (!postIds.length) return;
    const { error } = await supabase.from('engagements').delete().in('post_id', postIds);
    if (error) throw new Error(`Supabase delete failed: ${error.message}`);
  },
  mergeForPosts: async (newRows, postIds) => {
    if (postIds.length) {
      const { error: delErr } = await supabase.from('engagements').delete().in('post_id', postIds);
      if (delErr) throw new Error(`Supabase delete failed: ${delErr.message}`);
    }
    if (newRows.length) {
      const { error: insErr } = await supabase.from('engagements').insert(newRows);
      if (insErr) throw new Error(`Supabase insert failed: ${insErr.message}`);
    }
  },
};

// ── Schedule ──────────────────────────────────────────────────────────────────

export const scheduleApi = {
  get: async () => {
    const { data } = await supabase.from('user_schedules').select('*').maybeSingle();
    return data ?? { frequency: 'weekly', day_of_week: 1, hour: 9, enabled: false, last_run: null };
  },
  set: async (s) => {
    const userId = await getUserId();
    if (!userId) return;
    await supabase.from('user_schedules').upsert({
      user_id:     userId,
      frequency:   s.frequency,
      day_of_week: s.dayOfWeek ?? 1,
      hour:        s.hour ?? 9,
      enabled:     s.enabled ?? false,
      last_run:    s.lastRun ? new Date(s.lastRun).toISOString() : null,
      updated_at:  new Date().toISOString(),
    }, { onConflict: 'user_id' });
  },
};

// ── Settings ──────────────────────────────────────────────────────────────────

export const settingsApi = {
  hasApiKey: async () => {
    const { data } = await supabase.from('user_api_keys').select('user_id').maybeSingle();
    return !!data;
  },
  setApiToken: async (token) => {
    const headers = await authHeaders();
    const { error } = await supabase.functions.invoke('store-api-key', { body: { apify_token: token }, headers });
    if (error) throw new Error(error.message);
    return { success: true };
  },
  get: () => {
    const stored = localStorage.getItem('li_settings');
    return stored ? JSON.parse(stored) : {};
  },
  set: (data) => {
    localStorage.setItem('li_settings', JSON.stringify(data));
  },
  hasAnthropicKey: async () => {
    const { data } = await supabase.from('user_anthropic_keys').select('user_id').maybeSingle();
    return !!data;
  },
  setAnthropicKey: async (token) => {
    const headers = await authHeaders();
    const { error } = await supabase.functions.invoke('store-anthropic-key', { body: { anthropic_token: token }, headers });
    if (error) throw new Error(error.message);
    return { success: true };
  },
  getIcpCriteria: async () => {
    const { data } = await supabase.from('user_settings').select('icp_criteria').maybeSingle();
    return data?.icp_criteria ?? '';
  },
  setIcpCriteria: async (text) => {
    const userId = await getUserId();
    if (!userId) return;
    await supabase.from('user_settings').upsert(
      { user_id: userId, icp_criteria: text, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' }
    );
  },
};

// ── ICP Results ───────────────────────────────────────────────────────────────

export const icpApi = {
  getResults: async () => {
    const { data } = await supabase.from('icp_results').select('*');
    return data ?? [];
  },
  saveResult: async (result) => {
    const userId = await getUserId();
    if (!userId) return;
    await supabase.from('icp_results').upsert(
      { ...result, user_id: userId },
      { onConflict: 'user_id,profile_url' }
    );
  },
  createJob: async ({ mode, criteriaHash, total }) => {
    const userId = await getUserId();
    const { data } = await supabase.from('icp_jobs')
      .insert({ user_id: userId, mode, criteria_hash: criteriaHash, total, status: 'running' })
      .select('id').single();
    return data.id;
  },
  getJob: async (jobId) => {
    const { data } = await supabase.from('icp_jobs').select('*').eq('id', jobId).single();
    return data;
  },
  stopJob: async (jobId) => {
    await supabase.from('icp_jobs').update({ status: 'stopped', updated_at: new Date().toISOString() }).eq('id', jobId);
  },
  getActiveJob: async () => {
    const { data } = await supabase.from('icp_jobs').select('*')
      .eq('status', 'running').order('created_at', { ascending: false }).limit(1).maybeSingle();
    return data;
  },
  getEnrichedProfiles: async (profileUrls) => {
    if (!profileUrls.length) return [];
    const { data } = await supabase
      .from('enriched_profiles')
      .select('profile_url, enriched_data')
      .in('profile_url', profileUrls);
    return data ?? [];
  },
  saveEnrichedProfiles: async (entries) => {
    if (!entries.length) return;
    const userId = await getUserId();
    if (!userId) return;
    await supabase.from('enriched_profiles').upsert(
      entries.map(({ profile_url, enriched_data }) => ({
        user_id: userId,
        profile_url,
        enriched_data,
        enriched_at: new Date().toISOString(),
      })),
      { onConflict: 'user_id,profile_url' }
    );
  },
};

export const icpScheduleApi = {
  get: async () => {
    const { data } = await supabase.from('user_icp_schedules').select('*').maybeSingle();
    if (!data) return { enabled: false, frequency: 'Weekly', dayOfWeek: 1, hour: 9, mode: 'surface', lastRun: null };
    return { enabled: data.enabled, frequency: data.frequency, dayOfWeek: data.day_of_week, hour: data.hour, mode: data.mode, lastRun: data.last_run ?? null };
  },
  set: async ({ enabled, frequency, dayOfWeek, hour, mode, lastRun } = {}) => {
    const userId = await getUserId();
    if (!userId) return;
    await supabase.from('user_icp_schedules').upsert({
      user_id:     userId,
      enabled:     enabled ?? false,
      frequency:   frequency ?? 'Weekly',
      day_of_week: dayOfWeek ?? 1,
      hour:        hour ?? 9,
      mode:        mode ?? 'surface',
      ...(lastRun !== undefined ? { last_run: lastRun ? new Date(lastRun).toISOString() : null } : {}),
      updated_at:  new Date().toISOString(),
    }, { onConflict: 'user_id' });
  },
};

function extractIcpProfile(raw) {
  return {
    name:             `${raw.firstName ?? ''} ${raw.lastName ?? ''}`.trim(),
    headline:         raw.headline ?? '',
    location:         raw.location?.linkedinText ?? '',
    about:            (raw.about ?? '').slice(0, 500),
    topSkills:        raw.topSkills ?? '',
    connectionsCount: raw.connectionsCount ?? 0,
    followerCount:    raw.followerCount ?? 0,
    experience:       (raw.experience ?? []).map((e) => ({
      position:    e.position,
      company:     e.companyName,
      duration:    e.duration,
      description: e.description ? e.description.slice(0, 300) : null,
    })),
  };
}

export async function startIcpJob(jobId, profiles, icpCriteria, criteriaHash, mode) {
  const headers = await authHeaders();
  try {
    const { data, error } = await supabase.functions.invoke('run-icp-job', {
      body: { jobId, profiles, icpCriteria, criteriaHash, mode },
      headers,
    });
    if (error) throw new Error(error.message ?? 'Edge function error');
    if (data?.error) throw new Error(data.error);
    // 202 — background job running
  } catch (err) {
    // Mark job failed so polling stops and shows the error
    await supabase.from('icp_jobs').update({
      status: 'failed',
      error: err.message,
      updated_at: new Date().toISOString(),
    }).eq('id', jobId).catch(() => {});
  }
}

export async function enrichProfiles(profileUrls) {
  const urls = Array.isArray(profileUrls) ? profileUrls : [profileUrls];
  const raw = await runActorAsync('LpVuK3Zozwuipa5bp', {
    profileScraperMode: 'Profile details no email ($4 per 1k)',
    queries: urls,
  });
  return (Array.isArray(raw) ? raw : []).map(extractIcpProfile);
}

export async function checkIcp(profileData, icpCriteria) {
  const headers = await authHeaders();
  const { data, error } = await supabase.functions.invoke('icp-check', {
    body: { profileData, icpCriteria },
    headers,
  });
  if (error) throw new Error(error.message);
  if (data?.error) throw new Error(data.error);
  return data; // { match: boolean, reason: string }
}
