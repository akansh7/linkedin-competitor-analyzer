import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { decrypt } from '../_shared/encrypt.ts';

const APIFY_BASE = 'https://api.apify.com/v2';
const INTERVALS: Record<string, number> = {
  daily:    86_400_000,
  weekly:   604_800_000,
  biweekly: 1_209_600_000,
};

function urlToPostId(url: string): string {
  let h = 0;
  for (let i = 0; i < url.length; i++) h = (Math.imul(31, h) + url.charCodeAt(i)) | 0;
  return 'p' + Math.abs(h).toString(36);
}

function currentCTHour(): number {
  return parseInt(
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hour12: false }).format(new Date()),
    10
  );
}

function currentCTDow(): number {
  const ct = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Chicago' }));
  return ct.getDay();
}

function isDue(s: { frequency: string; day_of_week: number; hour: number; last_run: string | null }): boolean {
  const iv = INTERVALS[s.frequency];
  if (!iv) return false;
  const lastRun = s.last_run ? new Date(s.last_run).getTime() : 0;
  if (Date.now() - lastRun < iv) return false;
  if (currentCTHour() !== s.hour) return false;
  if (s.frequency !== 'daily' && currentCTDow() !== s.day_of_week) return false;
  return true;
}

async function runForUser(supabase: ReturnType<typeof createClient>, userId: string, encKey: string): Promise<void> {
  const { data: keyData } = await supabase.from('user_api_keys').select('encrypted_token').eq('user_id', userId).single();
  if (!keyData) throw new Error('No API key');
  const token = await decrypt(keyData.encrypted_token, encKey);

  const { data: competitors } = await supabase.from('competitors').select('url').eq('user_id', userId).eq('archived', false);
  if (!competitors?.length) return;

  const res = await fetch(
    `${APIFY_BASE}/acts/A3cAPGpwBEG8RJwse/run-sync-get-dataset-items?token=${token}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetUrls: competitors.map((c: { url: string }) => c.url),
        maxPosts: 50,
        includeQuotePosts: true,
        includeReposts: false,
        scrapeReactions: false,
        scrapeComments: false,
      }),
    }
  );
  if (!res.ok) throw new Error(`Apify error ${res.status}`);
  const data = await res.json();

  const posts = (Array.isArray(data) ? data : [])
    .filter((p: Record<string, unknown>) => p.linkedinUrl)
    .map((p: Record<string, unknown>) => ({
      id:      urlToPostId(p.linkedinUrl as string),
      url:     p.linkedinUrl as string,
      author:  ((p.author as Record<string, unknown>)?.name ?? p.authorName ?? '') as string,
      text:    ((p.text as string) || '').slice(0, 120),
      type:    p.postVideo ? 'video' : p.document ? 'document' : (p.postImages as unknown[])?.length ? 'image' : 'text',
      tracked: true,
      user_id: userId,
    }));

  if (posts.length) {
    await supabase.from('tracked_posts').upsert(posts, { onConflict: 'url', ignoreDuplicates: true });
  }
}

async function runSchedules() {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );
  const encKey = Deno.env.get('ENCRYPTION_KEY')!;
  if (!encKey) { console.error('ENCRYPTION_KEY not set'); return; }

  const { data: schedules, error } = await supabase.from('user_schedules').select('*').eq('enabled', true);
  if (error) { console.error('Failed to fetch schedules:', error.message); return; }

  for (const s of schedules ?? []) {
    if (!isDue(s)) continue;
    console.log(`Running schedule for user ${s.user_id}`);
    try {
      await runForUser(supabase, s.user_id, encKey);
      await supabase.from('user_schedules').update({ last_run: new Date().toISOString() }).eq('user_id', s.user_id);
      console.log(`Done for user ${s.user_id}`);
    } catch (err) {
      console.error(`Failed for user ${s.user_id}:`, err instanceof Error ? err.message : err);
    }
  }
}

// Deno.cron wakes this function on schedule — no external trigger needed
Deno.cron('linkedin-schedule-runner', '0 * * * *', runSchedules);

// Deno.serve required for Edge Functions; also allows manual trigger via POST
Deno.serve(async (req) => {
  if (req.method === 'POST') {
    await runSchedules();
    return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json' } });
  }
  return new Response('LinkedIn Schedule Runner active', { status: 200 });
});
