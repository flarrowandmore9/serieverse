import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@/lib/types';
import { fetchWidgetKey, uploadLocalWatched } from '@/lib/watched';
import { subirEspecialesLocales } from '@/lib/extras';
import { copiaAutomaticaSiToca } from '@/lib/backup';
import { olvidarListas } from '@/lib/userData';
import { olvidarPantallas } from '@/hooks/useAsyncData';

type AuthContextValue = {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  isAdmin: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function loadProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data as Profile | null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const cuenta = useRef<string | null>(null);
  useEffect(() => {
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      const quien = nextSession?.user.id ?? null;
      if (quien !== cuenta.current) {
        cuenta.current = quien;
        olvidarListas();
        olvidarPantallas();
      }
      setSession(nextSession);
      (async () => {
        if (!nextSession) {
          window.SerieVerseNativo?.borrarClave?.();
          setProfile(null);
          setLoading(false);
          return;
        }
        try {
          const loaded = await loadProfile(nextSession.user.id);
          setProfile(loaded);
          if (_event === 'SIGNED_IN' || _event === 'INITIAL_SESSION') {
            // Los vistos guardados sin cuenta pasan a la cuenta, y los widgets del móvil reciben su clave.
            void uploadLocalWatched();
            void subirEspecialesLocales();
            if (window.SerieVerseNativo?.guardarClave) {
              const key = await fetchWidgetKey();
              if (key) window.SerieVerseNativo.guardarClave(key, loaded?.name ?? '', loaded?.notify !== false);
            }
            void copiaAutomaticaSiToca();
          }
        } catch {
          setProfile(null);
        }
        setLoading(false);
      })();
    });
    return () => subscription.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;

  const refreshProfile = useCallback(async () => {
    if (!userId) return;
    setProfile(await loadProfile(userId));
  }, [userId]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      profile,
      loading,
      isAdmin: profile?.is_admin === true,
      refreshProfile,
      signOut,
    }),
    [session, profile, loading, refreshProfile, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
