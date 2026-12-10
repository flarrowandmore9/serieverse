import { useEffect, useRef, useState } from 'react';
import { Bell, BellOff, CalendarPlus, Check, Copy } from 'lucide-react';
import { relanzar, vibrar } from '@/lib/animaciones';
import { useAuth } from '@/context/AuthContext';
import { FUNCTIONS_URL, supabase } from '@/lib/supabase';
import { fetchWidgetKey } from '@/lib/watched';
import { getHideWatched, setHideWatched } from '@/lib/preferences';

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? 'bg-pastel-accent' : 'bg-slate-300 dark:bg-slate-700'}`}
    >
      <span className={`sv-bola absolute top-1 h-4 w-4 rounded-full bg-white shadow ${on ? 'left-6' : 'left-1'}`} />
    </button>
  );
}

// Ajustes de Mis Listas: avisos, calendario en el móvil y ocultar lo visto.
export default function LibrarySettings() {
  const { profile, refreshProfile } = useAuth();
  const [notify, setNotify] = useState(profile?.notify !== false);
  const [hideWatched, setHide] = useState(getHideWatched());
  const [key, setKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const native = Boolean(window.SerieVerseNativo);

  useEffect(() => {
    fetchWidgetKey().then(setKey);
  }, []);

  useEffect(() => setNotify(profile?.notify !== false), [profile?.notify]);

  const campana = useRef<HTMLSpanElement>(null);
  const changeNotify = async (value: boolean) => {
    setNotify(value);
    vibrar();
    // Al activar los avisos, la campana suena.
    if (value) window.requestAnimationFrame(() => relanzar(campana.current, 'sv-suena'));
    if (!profile) return;
    const { error } = await supabase.from('profiles').update({ notify: value }).eq('id', profile.id);
    if (error) setNotify(!value);
    else {
      await refreshProfile();
      if (key) window.SerieVerseNativo?.guardarClave?.(key, profile.name, value);
    }
  };

  const feedUrl = key ? `${FUNCTIONS_URL}/calendario?k=${key}` : null;
  const webcal = feedUrl?.replace(/^https:/, 'webcal:');

  const copy = async () => {
    if (!feedUrl) return;
    try {
      await navigator.clipboard.writeText(feedUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copia este enlace:', feedUrl);
    }
  };

  return (
    <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white px-5 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-4 py-4">
        <div className="flex items-start gap-3">
          <span ref={campana} className={`mt-0.5 inline-flex ${notify ? 'text-pastel-accent' : 'text-slate-400'}`}>
            {notify ? <Bell className="h-5 w-5" /> : <BellOff className="h-5 w-5" />}
          </span>
          <div>
          <p className="text-sm font-bold text-slate-900 dark:text-white">Avisos de episodios nuevos</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {native
              ? 'Notificación el día que se emite un episodio de tus series.'
              : 'Llegan como notificación en la app de Android.'}
          </p>
          </div>
        </div>
        <Toggle on={notify} onChange={changeNotify} label="Avisos de episodios nuevos" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 py-4">
        <div className="min-w-0">
          <p className="text-sm font-bold text-slate-900 dark:text-white">Calendario en el móvil</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Los episodios de tus series en Google Calendar o en el calendario del móvil. Se actualiza solo.
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          {webcal && !native && (
            <a
              href={webcal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-bold text-slate-700 ring-1 ring-slate-200 transition hover:text-pastel-accent hover:ring-pastel-accent dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              Suscribirse
            </a>
          )}
          <button
            type="button"
            disabled={!feedUrl}
            onClick={copy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-bold text-slate-700 ring-1 ring-slate-200 transition hover:text-pastel-accent hover:ring-pastel-accent disabled:opacity-50 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copiado' : 'Copiar enlace'}
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 py-4">
        <div>
          <p className="text-sm font-bold text-slate-900 dark:text-white">Ocultar episodios vistos en el calendario</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Para ver solo lo que tienes pendiente.</p>
        </div>
        <Toggle
          on={hideWatched}
          onChange={(v) => {
            setHide(v);
            setHideWatched(v);
          }}
          label="Ocultar episodios vistos en el calendario"
        />
      </div>
    </div>
  );
}
