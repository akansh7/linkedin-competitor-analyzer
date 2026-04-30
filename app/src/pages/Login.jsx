import { useState } from 'react';
import { ArrowRight, Loader2, Mail, CheckCircle2, ChevronLeft } from 'lucide-react';
import { supabase } from '../lib/supabase';

const bgStyle = {
  background: 'radial-gradient(ellipse 80% 60% at 50% 0%, rgba(193,95,60,0.18) 0%, rgba(250,227,212,0.12) 55%, #fff 100%)',
};

function inputStyle(focused) {
  return {
    width: '100%',
    background: '#fdf8f5',
    border: `1.5px solid ${focused ? '#c15f3c' : '#fae3d4'}`,
    borderRadius: '12px',
    padding: '14px 18px',
    fontSize: '15px',
    color: '#1a1a18',
    outline: 'none',
    fontFamily: 'inherit',
    transition: 'border-color 0.15s',
  };
}

export default function Login() {
  const [email,        setEmail]        = useState('');
  const [firstName,    setFirstName]    = useState('');
  const [lastName,     setLastName]     = useState('');
  const [step,         setStep]         = useState('email'); // 'email' | 'new-user' | 'sent'
  const [checking,     setChecking]     = useState(false);
  const [sending,      setSending]      = useState(false);
  const [error,        setError]        = useState('');
  const [emailFocused, setEmailFocused] = useState(false);
  const [firstFocused, setFirstFocused] = useState(false);
  const [lastFocused,  setLastFocused]  = useState(false);

  const handleContinue = async (e) => {
    e.preventDefault();
    if (!email.trim()) return;
    setChecking(true); setError('');
    try {
      const { data, error: queryErr } = await supabase
        .from('user_profiles')
        .select('id')
        .eq('email', email.toLowerCase().trim())
        .maybeSingle();
      if (queryErr) throw queryErr;
      if (data) {
        const { error: otpErr } = await supabase.auth.signInWithOtp({
          email: email.toLowerCase().trim(),
          options: { emailRedirectTo: window.location.origin + '/intelligence' },
        });
        if (otpErr) throw otpErr;
        setStep('sent');
      } else {
        setStep('new-user');
      }
    } catch (err) {
      setError(err.message ?? 'Something went wrong. Please try again.');
    } finally {
      setChecking(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (step === 'new-user' && (!firstName.trim() || !lastName.trim())) return;
    setSending(true); setError('');
    try {
      const opts = {
        emailRedirectTo: window.location.origin + '/intelligence',
        ...(step === 'new-user' ? { data: { first_name: firstName.trim(), last_name: lastName.trim() } } : {}),
      };
      const { error: err } = await supabase.auth.signInWithOtp({ email: email.toLowerCase().trim(), options: opts });
      if (err) throw err;
      setStep('sent');
    } catch (err) {
      setError(err.message ?? 'Failed to send magic link.');
    } finally {
      setSending(false);
    }
  };

  if (step === 'sent') {
    return (
      <div className="min-h-screen w-full flex items-center justify-center p-6" style={bgStyle}>
        <div className="w-full max-w-md text-center">
          <div className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-5"
            style={{ background: '#fdf3ee', border: '1px solid #fae3d4' }}>
            <Mail size={28} style={{ color: '#c15f3c' }} strokeWidth={1.5} />
          </div>
          <p className="font-serif text-2xl font-semibold mb-2" style={{ color: '#1a1a18' }}>Check your email</p>
          <p className="text-sm mb-1" style={{ color: '#b1ada1' }}>We sent a magic link to</p>
          <p className="text-sm font-semibold mb-6" style={{ color: '#1a1a18' }}>{email}</p>
          <p className="text-xs" style={{ color: '#b1ada1' }}>
            Click the link in the email to sign in. It expires in 1 hour.
          </p>
          <button
            type="button"
            className="mt-6 text-xs underline"
            style={{ color: '#b1ada1' }}
            onMouseEnter={(e) => e.currentTarget.style.color = '#c15f3c'}
            onMouseLeave={(e) => e.currentTarget.style.color = '#b1ada1'}
            onClick={() => { setStep('email'); setEmail(''); setFirstName(''); setLastName(''); }}>
            Use a different email
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full flex items-center justify-center p-6" style={bgStyle}>
      <div className="w-full max-w-md">

        <div className="mb-8 text-center">
          <img src="/logo.png" alt="Agentyug" className="mx-auto mb-5" style={{ width: '64px', height: '64px' }} />
          <h1 className="font-serif text-4xl font-bold leading-snug" style={{ color: '#1a1a18' }}>
            Steal Your Competitor Leads From LinkedIn
          </h1>
        </div>

        <div className="rounded-2xl p-10" style={{ background: '#fff', border: '1px solid #fae3d4', boxShadow: '0 4px 32px rgba(193,95,60,0.08)' }}>
          {step === 'email' ? (
            <>
              <p className="font-serif text-lg font-semibold mb-1" style={{ color: '#1a1a18' }}>Get started</p>
              <p className="text-sm mb-6" style={{ color: '#b1ada1' }}>Enter your email to continue</p>
              <form onSubmit={handleContinue} className="space-y-4">
                <input
                  type="email" value={email} required autoFocus
                  onChange={(e) => setEmail(e.target.value)}
                  onFocus={() => setEmailFocused(true)} onBlur={() => setEmailFocused(false)}
                  placeholder="you@company.com"
                  style={inputStyle(emailFocused)}
                />
                {error && <p className="text-xs" style={{ color: '#ef4444' }}>{error}</p>}
                <button type="submit" disabled={checking || !email.trim()}
                  className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl text-sm font-semibold transition-all"
                  style={{
                    background: checking || !email.trim() ? '#fae3d4' : '#c15f3c',
                    color:      checking || !email.trim() ? '#b1ada1' : '#fff',
                    cursor:     checking || !email.trim() ? 'not-allowed' : 'pointer',
                  }}
                  onMouseEnter={(e) => { if (!checking && email.trim()) e.currentTarget.style.background = '#a8512f'; }}
                  onMouseLeave={(e) => { if (!checking && email.trim()) e.currentTarget.style.background = '#c15f3c'; }}>
                  {checking ? <><Loader2 size={15} className="animate-spin" /> Checking…</> : <>Continue <ArrowRight size={15} /></>}
                </button>
              </form>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => { setStep('email'); setError(''); setFirstName(''); setLastName(''); }}
                className="flex items-center gap-1 text-xs mb-6"
                style={{ color: '#b1ada1' }}
                onMouseEnter={(e) => e.currentTarget.style.color = '#c15f3c'}
                onMouseLeave={(e) => e.currentTarget.style.color = '#b1ada1'}>
                <ChevronLeft size={13} /> Back
              </button>

              {step === 'new-user' && (
                <>
                  <p className="font-serif text-xl font-semibold mb-1" style={{ color: '#1a1a18' }}>Create account</p>
                  <p className="text-sm mb-6" style={{ color: '#b1ada1' }}>New here — tell us your name</p>
                </>
              )}
<form onSubmit={handleSubmit} className="space-y-4">
                <div className="flex items-center gap-2 px-4 py-3.5 rounded-xl text-sm"
                  style={{ background: '#fdf3ee', border: '1px solid #fae3d4', color: '#8f4428' }}>
                  <CheckCircle2 size={14} style={{ flexShrink: 0 }} />
                  {email}
                </div>

                {step === 'new-user' && (
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="text" value={firstName} required autoFocus
                      onChange={(e) => setFirstName(e.target.value)}
                      onFocus={() => setFirstFocused(true)} onBlur={() => setFirstFocused(false)}
                      placeholder="First name"
                      style={inputStyle(firstFocused)}
                    />
                    <input
                      type="text" value={lastName} required
                      onChange={(e) => setLastName(e.target.value)}
                      onFocus={() => setLastFocused(true)} onBlur={() => setLastFocused(false)}
                      placeholder="Last name"
                      style={inputStyle(lastFocused)}
                    />
                  </div>
                )}

                {error && <p className="text-xs" style={{ color: '#ef4444' }}>{error}</p>}

                <button type="submit" disabled={sending || (step === 'new-user' && (!firstName.trim() || !lastName.trim()))}
                  className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl text-sm font-semibold transition-all"
                  style={{
                    background: sending ? '#fae3d4' : '#c15f3c',
                    color:      sending ? '#b1ada1' : '#fff',
                    cursor:     sending ? 'not-allowed' : 'pointer',
                  }}
                  onMouseEnter={(e) => { if (!sending) e.currentTarget.style.background = '#a8512f'; }}
                  onMouseLeave={(e) => { if (!sending) e.currentTarget.style.background = '#c15f3c'; }}>
                  {sending
                    ? <><Loader2 size={15} className="animate-spin" /> Sending…</>
                    : <><Mail size={15} /> Send magic link</>}
                </button>
              </form>
            </>
          )}
        </div>

        <p className="text-center text-xs mt-5" style={{ color: '#b1ada1' }}>
          By continuing, you agree to our terms of service.
        </p>
      </div>
    </div>
  );
}
