import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { decrypt } from '../_shared/encrypt.ts';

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

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return new Response('Invalid JSON', { status: 400, headers: corsHeaders }); }

  const { jobId, profiles, icpCriteria, criteriaHash, mode } = body as {
    jobId: string;
    profiles: Array<{ profile_url: string; name: string; headline?: string; experience?: unknown[]; location?: string; about?: string; topSkills?: string }>;
    icpCriteria: string;
    criteriaHash: string;
    mode: string;
  };

  if (!jobId || !profiles || !icpCriteria) {
    return new Response(JSON.stringify({ error: 'Missing required fields' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const serviceClient = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  const failJob = async (msg: string) => {
    await serviceClient.from('icp_jobs').update({
      status: 'failed',
      error: msg,
      updated_at: new Date().toISOString(),
    }).eq('id', jobId);
  };

  // Get and decrypt Anthropic key
  const encryptionKey = Deno.env.get('ENCRYPTION_KEY');
  if (!encryptionKey) {
    await failJob('Server misconfigured: missing ENCRYPTION_KEY');
    return new Response(JSON.stringify({ error: 'Server misconfigured' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const { data: keyRow, error: keyErr } = await serviceClient
    .from('user_anthropic_keys')
    .select('encrypted_token')
    .eq('user_id', user.id)
    .maybeSingle();

  if (keyErr || !keyRow) {
    await failJob('No Anthropic API key found. Please add your key in Settings.');
    return new Response(JSON.stringify({ error: 'No Anthropic key configured' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let anthropicKey: string;
  try {
    anthropicKey = await decrypt(keyRow.encrypted_token, encryptionKey);
  } catch {
    await failJob('Failed to decrypt Anthropic API key.');
    return new Response(JSON.stringify({ error: 'Key decryption failed' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // Filter out already-processed profiles
  const { data: existingResults } = await serviceClient
    .from('icp_results')
    .select('profile_url')
    .eq('user_id', user.id)
    .eq('criteria_hash', criteriaHash);

  const processedUrls = new Set((existingResults ?? []).map((r: { profile_url: string }) => r.profile_url));
  const pending = profiles.filter((p) => !processedUrls.has(p.profile_url));
  const initialDone = profiles.length - pending.length;

  // Update job with accurate counts
  await serviceClient.from('icp_jobs').update({
    done: initialDone,
    total: profiles.length,
    updated_at: new Date().toISOString(),
  }).eq('id', jobId);

  // Return 202 immediately, process in background
  EdgeRuntime.waitUntil(processJob({
    jobId, pending, icpCriteria, criteriaHash, mode,
    userId: user.id, anthropicKey, serviceClient, initialDone,
  }));

  return new Response(JSON.stringify({ ok: true, jobId }), {
    status: 202,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});

async function processJob({
  jobId, pending, icpCriteria, criteriaHash, mode,
  userId, anthropicKey, serviceClient, initialDone,
}: {
  jobId: string;
  pending: Array<{ profile_url: string; name: string; headline?: string; experience?: unknown[]; location?: string; about?: string; topSkills?: string }>;
  icpCriteria: string;
  criteriaHash: string;
  mode: string;
  userId: string;
  anthropicKey: string;
  serviceClient: ReturnType<typeof createClient>;
  initialDone: number;
}) {
  let done = initialDone;

  for (const profile of pending) {
    // Check for stop signal
    const { data: job } = await serviceClient.from('icp_jobs').select('status').eq('id', jobId).single();
    if (job?.status === 'stopped') break;

    try {
      const result = await callAnthropic(anthropicKey, profile, icpCriteria);
      await serviceClient.from('icp_results').upsert(
        {
          user_id: userId,
          profile_url: profile.profile_url,
          name: profile.name,
          is_match: result.match,
          reason: result.reason,
          mode,
          criteria_hash: criteriaHash,
        },
        { onConflict: 'user_id,profile_url' }
      );
    } catch {
      // skip individual failures, keep processing
    }

    done++;
    await serviceClient.from('icp_jobs').update({
      done,
      updated_at: new Date().toISOString(),
    }).eq('id', jobId);
  }

  const { data: finalJob } = await serviceClient.from('icp_jobs').select('status').eq('id', jobId).single();
  if (finalJob?.status === 'running') {
    await serviceClient.from('icp_jobs').update({
      status: 'completed',
      updated_at: new Date().toISOString(),
    }).eq('id', jobId);
  }
}

async function callAnthropic(
  apiKey: string,
  profile: { profile_url: string; name: string; headline?: string; experience?: unknown[]; location?: string; about?: string; topSkills?: string },
  icpCriteria: string
): Promise<{ match: boolean; reason: string }> {
  const profileData: Record<string, unknown> = {
    name: profile.name,
    headline: profile.headline ?? '',
    experience: profile.experience ?? [],
    profile_url: profile.profile_url,
  };
  if (profile.location)  profileData.location  = profile.location;
  if (profile.about)     profileData.about     = profile.about;
  if (profile.topSkills) profileData.topSkills = profile.topSkills;

  const prompt = `You are an ICP (Ideal Customer Profile) qualifier.
ICP Criteria: ${icpCriteria}
Profile data: ${JSON.stringify(profileData)}
Does this person match the ICP? Reply ONLY with valid JSON: {"match": true, "reason": "one sentence"}`;

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 150,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Anthropic API error ${res.status}: ${errText}`);
  }

  const data = await res.json();
  const text = data.content?.[0]?.text ?? '';

  // Extract JSON from response
  const jsonMatch = text.match(/\{[^}]+\}/);
  if (!jsonMatch) throw new Error('Could not parse Anthropic response');

  const parsed = JSON.parse(jsonMatch[0]);
  return { match: Boolean(parsed.match), reason: String(parsed.reason ?? '') };
}
