import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { decrypt } from '../_shared/encrypt.ts';

const APIFY_BASE = 'https://api.apify.com/v2';

async function getApifyToken(userId: string, encryptionKey: string): Promise<string> {
  const serviceClient = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );
  const { data, error } = await serviceClient
    .from('user_api_keys')
    .select('encrypted_token')
    .eq('user_id', userId)
    .single();
  if (error || !data) throw new Error('No API key found. Please add your Apify token in Settings.');
  return decrypt(data.encrypted_token, encryptionKey);
}

Deno.serve(async (req) => {
  const corsRes = handleCors(req);
  if (corsRes) return corsRes;

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return new Response('Unauthorized', { status: 401, headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } }
  );

  const { data: { user }, error: authErr } = await supabase.auth.getUser();
  if (authErr || !user) return new Response('Unauthorized', { status: 401, headers: corsHeaders });

  const encryptionKey = Deno.env.get('ENCRYPTION_KEY');
  if (!encryptionKey) return new Response('Server misconfigured', { status: 500, headers: corsHeaders });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return new Response('Invalid JSON', { status: 400, headers: corsHeaders }); }

  const { action, ...params } = body;
  const jsonHeaders = { ...corsHeaders, 'Content-Type': 'application/json' };

  try {
    const token = await getApifyToken(user.id, encryptionKey);

    if (action === 'start-run') {
      const { actorId, input } = params as { actorId: string; input: unknown };
      const res = await fetch(`${APIFY_BASE}/acts/${actorId}/runs?token=${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(`Apify start failed: ${res.status}`);
      return new Response(JSON.stringify(data), { headers: jsonHeaders });
    }

    if (action === 'check-run') {
      const { runId } = params as { runId: string };
      const res = await fetch(`${APIFY_BASE}/actor-runs/${runId}?token=${token}`);
      const data = await res.json();
      if (!res.ok) throw new Error(`Apify poll failed: ${res.status}`);
      return new Response(JSON.stringify(data), { headers: jsonHeaders });
    }

    if (action === 'fetch-dataset') {
      const { datasetId, offset = 0, limit = 250000 } = params as { datasetId: string; offset?: number; limit?: number };
      const res = await fetch(`${APIFY_BASE}/datasets/${datasetId}/items?token=${token}&limit=${limit}&offset=${offset}`);
      const data = await res.json();
      if (!res.ok) throw new Error(`Apify dataset failed: ${res.status}`);
      return new Response(JSON.stringify(data), { headers: jsonHeaders });
    }

    if (action === 'scrape-posts') {
      const { targetUrls, maxPosts = 50 } = params as { targetUrls: string[]; maxPosts?: number };
      const res = await fetch(
        `${APIFY_BASE}/acts/A3cAPGpwBEG8RJwse/run-sync-get-dataset-items?token=${token}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetUrls, maxPosts,
            includeQuotePosts: true, includeReposts: false,
            scrapeReactions: false, scrapeComments: false,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(`Apify scrape-posts failed: ${res.status}`);
      return new Response(JSON.stringify(data), { headers: jsonHeaders });
    }

    return new Response(JSON.stringify({ error: `Unknown action: ${action}` }), { status: 400, headers: jsonHeaders });

  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return new Response(JSON.stringify({ error: message }), { status: 500, headers: jsonHeaders });
  }
});
