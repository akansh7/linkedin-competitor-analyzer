import { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user,    setUser]    = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  const syncProfile = async (u) => {
    if (!u) { setProfile(null); return; }
    const { data } = await supabase
      .from('user_profiles')
      .select('*')
      .eq('id', u.id)
      .maybeSingle();

    if (data) {
      setProfile(data);
    } else {
      // First sign-in: create profile from magic-link metadata
      const meta = u.user_metadata ?? {};
      const row = {
        id:         u.id,
        email:      u.email,
        first_name: meta.first_name ?? '',
        last_name:  meta.last_name  ?? '',
      };
      await supabase.from('user_profiles').upsert(row, { onConflict: 'id', ignoreDuplicates: true });
      setProfile(row);
    }
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      const u = session?.user ?? null;
      setUser(u);
      syncProfile(u).finally(() => setLoading(false));
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const u = session?.user ?? null;
      setUser(u);
      syncProfile(u);
    });

    return () => subscription.unsubscribe();
  }, []);

  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setProfile(null);
  };

  return (
    <AuthContext.Provider value={{ user, profile, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
