import { useState, useEffect } from 'react';
import Sidebar from '../components/Sidebar';
import Header from '../components/Header';
import { settingsApi, icpScheduleApi } from '../services/api';
import { Eye, EyeOff, CheckCircle2, Key, ExternalLink, Info, Target, Clock } from 'lucide-react';

const FREQ_OPTIONS = ['Daily', 'Weekly', 'Biweekly'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const schedInputStyle = {
  background: '#f4f3ee', border: '1px solid #fae3d4', borderRadius: '10px',
  padding: '6px 12px', fontSize: '14px', color: '#1a1a18', outline: 'none', fontFamily: 'inherit',
};

function Section({ title, description, children }) {
  return (
    <div className="rounded-xl overflow-hidden" style={{ background: '#fff', border: '1px solid #fae3d4' }}>
      <div className="px-6 py-4" style={{ borderBottom: '1px solid #fae3d4' }}>
        <p className="font-serif text-base font-semibold" style={{ color: '#1a1a18' }}>{title}</p>
        {description && <p className="text-sm mt-0.5" style={{ color: '#b1ada1' }}>{description}</p>}
      </div>
      <div className="p-6">{children}</div>
    </div>
  );
}

export default function Settings() {
  const [apiToken,       setApiToken]       = useState('');
  const [showToken,      setShowToken]      = useState(false);
  const [success,        setSuccess]        = useState('');
  const [saving,         setSaving]         = useState(false);
  const [focused,        setFocused]        = useState(false);
  const [connected,      setConnected]      = useState(false);
  const [anthropicToken, setAnthropicToken] = useState('');
  const [showAnthToken,  setShowAnthToken]  = useState(false);
  const [anthSuccess,    setAnthSuccess]    = useState('');
  const [anthSaving,     setAnthSaving]     = useState(false);
  const [anthFocused,    setAnthFocused]    = useState(false);
  const [anthConnected,  setAnthConnected]  = useState(false);
  const [icpCriteria,    setIcpCriteria]    = useState('');
  const [icpSaving,      setIcpSaving]      = useState(false);
  const [icpSuccess,     setIcpSuccess]     = useState('');
  const [icpFocused,     setIcpFocused]     = useState(false);
  const [icpSchedule,    setIcpSchedule]    = useState({ enabled: false, frequency: 'Weekly', dayOfWeek: 1, hour: 9, mode: 'surface' });
  const [icpSchedSaving, setIcpSchedSaving] = useState(false);
  const [icpSchedSuccess,setIcpSchedSuccess]= useState('');

  useEffect(() => {
    settingsApi.hasApiKey().then(setConnected);
    settingsApi.hasAnthropicKey().then(setAnthConnected);
    settingsApi.getIcpCriteria().then(setIcpCriteria);
    icpScheduleApi.get().then(setIcpSchedule);
  }, []);

  const handleIcpSchedSave = async () => {
    setIcpSchedSaving(true);
    try {
      await icpScheduleApi.set(icpSchedule);
      setIcpSchedSuccess('Schedule saved!');
      setTimeout(() => setIcpSchedSuccess(''), 4000);
    } finally {
      setIcpSchedSaving(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!apiToken.trim()) return;
    setSaving(true);
    try {
      await settingsApi.setApiToken(apiToken.trim());
      setConnected(true);
      setSuccess('Token saved successfully!');
      setApiToken('');
      setTimeout(() => setSuccess(''), 5000);
    } finally {
      setSaving(false);
    }
  };

  const handleAnthropicSave = async (e) => {
    e.preventDefault();
    if (!anthropicToken.trim()) return;
    setAnthSaving(true);
    try {
      await settingsApi.setAnthropicKey(anthropicToken.trim());
      setAnthConnected(true);
      setAnthSuccess('Key saved successfully!');
      setAnthropicToken('');
      setTimeout(() => setAnthSuccess(''), 5000);
    } finally {
      setAnthSaving(false);
    }
  };

  const handleIcpSave = async (e) => {
    e.preventDefault();
    setIcpSaving(true);
    try {
      await settingsApi.setIcpCriteria(icpCriteria);
      setIcpSuccess('ICP criteria saved!');
      setTimeout(() => setIcpSuccess(''), 4000);
    } finally {
      setIcpSaving(false);
    }
  };

  return (
    <div className="flex h-screen" style={{ background: '#f4f3ee' }}>
      <Sidebar />
      <div className="flex-1 flex flex-col overflow-hidden">
        <Header title="Settings" subtitle="Manage your integrations and preferences" />
        <main className="flex-1 overflow-y-auto p-8">
          <div className="max-w-4xl mx-auto space-y-6">

            {/* Apify + Anthropic side-by-side */}
            <div className="grid grid-cols-2 gap-4">

              {/* Apify */}
              <Section
                title="Apify Integration"
                description="Enable LinkedIn scraping."
              >
                <div className="flex items-center gap-3 rounded-xl px-4 py-3 mb-5"
                  style={{
                    background: connected ? '#f0fdf4' : '#f4f3ee',
                    border: `1px solid ${connected ? '#bbf7d0' : '#fae3d4'}`,
                  }}>
                  <div className="w-2 h-2 rounded-full flex-shrink-0"
                    style={{ background: connected ? '#16a34a' : '#b1ada1' }} />
                  {connected ? (
                    <div className="flex items-center gap-2 flex-1">
                      <CheckCircle2 size={15} style={{ color: '#16a34a' }} />
                      <span className="text-sm font-medium" style={{ color: '#16a34a' }}>Connected</span>
                    </div>
                  ) : (
                    <span className="text-sm" style={{ color: '#b1ada1' }}>Not connected</span>
                  )}
                </div>

                <div className="flex gap-2 p-3 rounded-xl mb-5 text-xs" style={{ background: '#fdf3ee', border: '1px solid #fae3d4' }}>
                  <Info size={14} className="flex-shrink-0 mt-0.5" style={{ color: '#d07550' }} />
                  <span style={{ color: '#8f4428' }}>
                    Get your token at{' '}
                    <a href="https://apify.com/account/integrations" target="_blank" rel="noopener noreferrer"
                      className="font-medium underline inline-flex items-center gap-0.5" style={{ color: '#c15f3c' }}>
                      apify.com <ExternalLink size={10} />
                    </a>
                    . Free plan: 5 runs/month.
                  </span>
                </div>

                <form onSubmit={handleSave} className="space-y-3">
                  <label className="text-xs font-medium block" style={{ color: '#b1ada1' }}>
                    {connected ? 'Replace token' : 'Apify API token'}
                  </label>
                  <div className="flex gap-2">
                    <div className="flex-1 relative">
                      <div className="absolute left-3 top-1/2 -translate-y-1/2">
                        <Key size={15} style={{ color: '#b1ada1' }} />
                      </div>
                      <input
                        type={showToken ? 'text' : 'password'}
                        value={apiToken}
                        onChange={(e) => setApiToken(e.target.value)}
                        onFocus={() => setFocused(true)}
                        onBlur={() => setFocused(false)}
                        placeholder="apify_api_…"
                        style={{
                          width: '100%', background: '#f4f3ee',
                          border: `1px solid ${focused ? '#c15f3c' : '#fae3d4'}`,
                          borderRadius: '10px', padding: '10px 36px 10px 36px',
                          fontSize: '13px', color: '#1a1a18', outline: 'none',
                          fontFamily: 'monospace', transition: 'border-color 0.15s',
                        }}
                      />
                      <button type="button" onClick={() => setShowToken((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 transition-colors"
                        style={{ color: '#b1ada1' }}
                        onMouseEnter={(e) => e.currentTarget.style.color = '#1a1a18'}
                        onMouseLeave={(e) => e.currentTarget.style.color = '#b1ada1'}>
                        {showToken ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                    <button type="submit" disabled={saving || !apiToken.trim()}
                      className="px-4 py-2.5 rounded-xl text-sm font-medium transition-all flex-shrink-0"
                      style={{
                        background: saving || !apiToken.trim() ? '#fae3d4' : '#c15f3c',
                        color:      saving || !apiToken.trim() ? '#b1ada1' : '#fff',
                        cursor:     saving || !apiToken.trim() ? 'not-allowed' : 'pointer',
                      }}
                      onMouseEnter={(e) => { if (!saving && apiToken.trim()) e.currentTarget.style.background = '#a8512f'; }}
                      onMouseLeave={(e) => { if (!saving && apiToken.trim()) e.currentTarget.style.background = '#c15f3c'; }}>
                      {saving ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                  {success && (
                    <div className="flex items-center gap-2 text-sm px-4 py-2.5 rounded-xl"
                      style={{ background: '#f0fdf4', color: '#16a34a', border: '1px solid #bbf7d0' }}>
                      <CheckCircle2 size={15} /> {success}
                    </div>
                  )}
                </form>
              </Section>

              {/* Anthropic */}
              <Section
                title="Anthropic Integration"
                description="Enable AI-powered ICP checking."
              >
                <div className="flex items-center gap-3 rounded-xl px-4 py-3 mb-5"
                  style={{
                    background: anthConnected ? '#f0fdf4' : '#f4f3ee',
                    border: `1px solid ${anthConnected ? '#bbf7d0' : '#fae3d4'}`,
                  }}>
                  <div className="w-2 h-2 rounded-full flex-shrink-0"
                    style={{ background: anthConnected ? '#16a34a' : '#b1ada1' }} />
                  {anthConnected ? (
                    <div className="flex items-center gap-2 flex-1">
                      <CheckCircle2 size={15} style={{ color: '#16a34a' }} />
                      <span className="text-sm font-medium" style={{ color: '#16a34a' }}>Connected</span>
                    </div>
                  ) : (
                    <span className="text-sm" style={{ color: '#b1ada1' }}>Not connected</span>
                  )}
                </div>

                <div className="flex gap-2 p-3 rounded-xl mb-5 text-xs" style={{ background: '#fdf3ee', border: '1px solid #fae3d4' }}>
                  <Info size={14} className="flex-shrink-0 mt-0.5" style={{ color: '#d07550' }} />
                  <span style={{ color: '#8f4428' }}>
                    Get your key at{' '}
                    <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener noreferrer"
                      className="font-medium underline inline-flex items-center gap-0.5" style={{ color: '#c15f3c' }}>
                      console.anthropic.com <ExternalLink size={10} />
                    </a>
                    {' '}Encrypted, never exposed.
                  </span>
                </div>

                <form onSubmit={handleAnthropicSave} className="space-y-3">
                  <label className="text-xs font-medium block" style={{ color: '#b1ada1' }}>
                    {anthConnected ? 'Replace key' : 'Anthropic API key'}
                  </label>
                  <div className="flex gap-2">
                    <div className="flex-1 relative">
                      <div className="absolute left-3 top-1/2 -translate-y-1/2">
                        <Key size={15} style={{ color: '#b1ada1' }} />
                      </div>
                      <input
                        type={showAnthToken ? 'text' : 'password'}
                        value={anthropicToken}
                        onChange={(e) => setAnthropicToken(e.target.value)}
                        onFocus={() => setAnthFocused(true)}
                        onBlur={() => setAnthFocused(false)}
                        placeholder="sk-ant-…"
                        style={{
                          width: '100%', background: '#f4f3ee',
                          border: `1px solid ${anthFocused ? '#c15f3c' : '#fae3d4'}`,
                          borderRadius: '10px', padding: '10px 36px 10px 36px',
                          fontSize: '13px', color: '#1a1a18', outline: 'none',
                          fontFamily: 'monospace', transition: 'border-color 0.15s',
                        }}
                      />
                      <button type="button" onClick={() => setShowAnthToken((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 transition-colors"
                        style={{ color: '#b1ada1' }}
                        onMouseEnter={(e) => e.currentTarget.style.color = '#1a1a18'}
                        onMouseLeave={(e) => e.currentTarget.style.color = '#b1ada1'}>
                        {showAnthToken ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                    <button type="submit" disabled={anthSaving || !anthropicToken.trim()}
                      className="px-4 py-2.5 rounded-xl text-sm font-medium transition-all flex-shrink-0"
                      style={{
                        background: anthSaving || !anthropicToken.trim() ? '#fae3d4' : '#c15f3c',
                        color:      anthSaving || !anthropicToken.trim() ? '#b1ada1' : '#fff',
                        cursor:     anthSaving || !anthropicToken.trim() ? 'not-allowed' : 'pointer',
                      }}
                      onMouseEnter={(e) => { if (!anthSaving && anthropicToken.trim()) e.currentTarget.style.background = '#a8512f'; }}
                      onMouseLeave={(e) => { if (!anthSaving && anthropicToken.trim()) e.currentTarget.style.background = '#c15f3c'; }}>
                      {anthSaving ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                  {anthSuccess && (
                    <div className="flex items-center gap-2 text-sm px-4 py-2.5 rounded-xl"
                      style={{ background: '#f0fdf4', color: '#16a34a', border: '1px solid #bbf7d0' }}>
                      <CheckCircle2 size={15} /> {anthSuccess}
                    </div>
                  )}
                </form>
              </Section>

            </div>

            {/* ICP Criteria */}
            <Section
              title="ICP Criteria"
              description="Define your Ideal Customer Profile so the AI knows who to flag in engagements."
            >
              <div
                className="flex gap-2 p-3 rounded-xl mb-5 text-xs"
                style={{ background: '#fdf3ee', border: '1px solid #fae3d4' }}
              >
                <Target size={14} className="flex-shrink-0 mt-0.5" style={{ color: '#d07550' }} />
                <span style={{ color: '#8f4428' }}>
                  Describe your ideal customer — industry, role, seniority, company size, buying signals, etc. The more specific, the better the AI matching.
                </span>
              </div>

              <form onSubmit={handleIcpSave} className="space-y-3">
                <textarea
                  value={icpCriteria}
                  onChange={(e) => setIcpCriteria(e.target.value)}
                  onFocus={() => setIcpFocused(true)}
                  onBlur={() => setIcpFocused(false)}
                  rows={5}
                  placeholder="Example: B2B SaaS founders or heads of sales at companies with 10–200 employees. They are actively building outbound pipelines. Prefer US/UK-based. Signals: talking about GTM, cold email, revenue growth, or AI automation..."
                  style={{
                    width: '100%',
                    background: '#f4f3ee',
                    border: `1px solid ${icpFocused ? '#c15f3c' : '#fae3d4'}`,
                    borderRadius: '10px',
                    padding: '12px 14px',
                    fontSize: '14px',
                    color: '#1a1a18',
                    outline: 'none',
                    fontFamily: 'inherit',
                    resize: 'vertical',
                    transition: 'border-color 0.15s',
                  }}
                />
                <div className="flex items-center gap-3">
                  <button
                    type="submit"
                    disabled={icpSaving}
                    className="px-5 py-2.5 rounded-xl text-sm font-medium transition-all"
                    style={{
                      background: icpSaving ? '#fae3d4' : '#c15f3c',
                      color:      icpSaving ? '#b1ada1' : '#fff',
                      cursor:     icpSaving ? 'not-allowed' : 'pointer',
                    }}
                    onMouseEnter={(e) => { if (!icpSaving) e.currentTarget.style.background = '#a8512f'; }}
                    onMouseLeave={(e) => { if (!icpSaving) e.currentTarget.style.background = '#c15f3c'; }}
                  >
                    {icpSaving ? 'Saving…' : 'Save ICP criteria'}
                  </button>
                  {icpSuccess && (
                    <div className="flex items-center gap-1.5 text-sm" style={{ color: '#c15f3c' }}>
                      <CheckCircle2 size={14} /> {icpSuccess}
                    </div>
                  )}
                </div>
              </form>
            </Section>

            {/* ICP Auto-Check Schedule */}
            <Section
              title="ICP Auto-Check Schedule"
              description="Automatically run ICP checks on new engagements at a set interval — no manual effort needed."
            >
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setIcpSchedule((s) => ({ ...s, enabled: !s.enabled }))}
                    style={{ width: 40, height: 22, borderRadius: 11, background: icpSchedule.enabled ? '#16a34a' : '#d1d5db', border: 'none', cursor: 'pointer', position: 'relative', flexShrink: 0 }}>
                    <span className="absolute top-0.5 w-[17px] h-[17px] rounded-full bg-white transition-all"
                      style={{ left: icpSchedule.enabled ? '19px' : '3px', boxShadow: '0 1px 3px rgba(0,0,0,.2)' }} />
                  </button>
                  <span className="text-sm font-medium" style={{ color: '#1a1a18' }}>
                    Auto-check {icpSchedule.enabled ? 'enabled' : 'disabled'}
                  </span>
                </div>

                {icpSchedule.enabled && (
                  <>
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide mb-2" style={{ color: '#b1ada1' }}>Check Mode</p>
                      <div className="flex gap-2">
                        {[
                          { value: 'surface',  label: 'Surface Check',  hint: 'Fast — uses profile headline only' },
                          { value: 'enriched', label: 'Enrich & Check', hint: 'Deeper — uses Apify credits' },
                        ].map(({ value, label, hint }) => (
                          <button key={value} type="button" title={hint}
                            onClick={() => setIcpSchedule((s) => ({ ...s, mode: value }))}
                            className="flex-1 px-3 py-2.5 rounded-xl text-sm font-medium text-center"
                            style={{
                              background: icpSchedule.mode === value ? '#c15f3c' : '#f4f3ee',
                              color:      icpSchedule.mode === value ? '#fff' : '#1a1a18',
                              border:     `1px solid ${icpSchedule.mode === value ? '#c15f3c' : '#fae3d4'}`,
                              cursor: 'pointer',
                            }}>
                            {label}
                          </button>
                        ))}
                      </div>
                      {icpSchedule.mode === 'enriched' && (
                        <p className="text-xs mt-2" style={{ color: '#b1ada1' }}>
                          Enriched checks require Apify credits. When due, the ICP panel will prompt you to confirm before running.
                        </p>
                      )}
                    </div>

                    <div className="flex gap-4 flex-wrap items-end">
                      <div>
                        <p className="text-xs font-medium uppercase tracking-wide mb-1.5" style={{ color: '#b1ada1' }}>Frequency</p>
                        <div className="flex gap-1 p-1 rounded-xl" style={{ background: '#f4f3ee', border: '1px solid #fae3d4' }}>
                          {FREQ_OPTIONS.map((f) => (
                            <button key={f} type="button"
                              onClick={() => setIcpSchedule((s) => ({ ...s, frequency: f }))}
                              className="px-3 py-1 rounded-lg text-xs font-medium"
                              style={{ background: icpSchedule.frequency === f ? '#c15f3c' : 'transparent', color: icpSchedule.frequency === f ? '#fff' : '#b1ada1' }}>
                              {f}
                            </button>
                          ))}
                        </div>
                      </div>
                      {icpSchedule.frequency !== 'Daily' && (
                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide mb-1.5" style={{ color: '#b1ada1' }}>Day</p>
                          <div className="flex gap-1 p-1 rounded-xl" style={{ background: '#f4f3ee', border: '1px solid #fae3d4' }}>
                            {DAYS.map((d, idx) => (
                              <button key={d} type="button"
                                onClick={() => setIcpSchedule((s) => ({ ...s, dayOfWeek: idx }))}
                                className="w-8 py-1 rounded-lg text-xs font-medium"
                                style={{ background: icpSchedule.dayOfWeek === idx ? '#c15f3c' : 'transparent', color: icpSchedule.dayOfWeek === idx ? '#fff' : '#b1ada1' }}>
                                {d}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      <div>
                        <p className="text-xs font-medium uppercase tracking-wide mb-1.5" style={{ color: '#b1ada1' }}>
                          <Clock size={10} className="inline mr-1" />Hour (24h)
                        </p>
                        <input type="number" min="0" max="23" value={icpSchedule.hour}
                          onChange={(e) => setIcpSchedule((s) => ({ ...s, hour: Number(e.target.value) }))}
                          style={{ ...schedInputStyle, width: '72px' }} />
                      </div>
                    </div>
                  </>
                )}

                <div className="flex items-center gap-3">
                  <button type="button" disabled={icpSchedSaving} onClick={handleIcpSchedSave}
                    className="px-5 py-2.5 rounded-xl text-sm font-medium"
                    style={{
                      background: icpSchedSaving ? '#fae3d4' : '#c15f3c',
                      color:      icpSchedSaving ? '#b1ada1' : '#fff',
                      cursor:     icpSchedSaving ? 'not-allowed' : 'pointer',
                    }}
                    onMouseEnter={(e) => { if (!icpSchedSaving) e.currentTarget.style.background = '#a8512f'; }}
                    onMouseLeave={(e) => { if (!icpSchedSaving) e.currentTarget.style.background = '#c15f3c'; }}>
                    {icpSchedSaving ? 'Saving…' : 'Save schedule'}
                  </button>
                  {icpSchedSuccess && (
                    <div className="flex items-center gap-1.5 text-sm" style={{ color: '#16a34a' }}>
                      <CheckCircle2 size={14} /> {icpSchedSuccess}
                    </div>
                  )}
                </div>
              </div>
            </Section>

            {/* About */}
            <Section title="About">
              <div className="space-y-2 text-sm" style={{ color: '#b1ada1' }}>
                <div className="flex justify-between">
                  <span>App</span>
                  <span style={{ color: '#1a1a18' }}>Competitor Analyzer</span>
                </div>
                <div className="flex justify-between">
                  <span>Built by</span>
                  <span style={{ color: '#1a1a18' }}>Agentyug</span>
                </div>
                <div className="flex justify-between">
                  <span>Data storage</span>
                  <span style={{ color: '#1a1a18' }}>Supabase</span>
                </div>
              </div>
            </Section>

          </div>
        </main>
      </div>
    </div>
  );
}
