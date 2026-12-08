import { useEffect, useState, type FormEvent } from 'react';
import { Check, Eye, EyeOff, Loader2 } from 'lucide-react';
import Modal from '@/components/Modal';
import { hashInicial, supabase } from '@/lib/supabase';

type Estado = { tipo: 'nueva' } | { tipo: 'confirmada' } | { tipo: 'correo' } | { tipo: 'hecho' } | { tipo: 'error'; texto: string };

const inputClass =
  'w-full rounded-xl border border-slate-200 bg-pastel-cream px-3.5 py-2.5 pr-11 text-sm text-slate-900 focus:border-pastel-accent focus:outline-none focus:ring-2 focus:ring-pastel-accent/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';

function errorDeEnlace(texto: string): string {
  if (/expired|invalid/i.test(texto)) return 'El enlace ha caducado o ya se usó. Pide otro desde la app.';
  return 'No se pudo completar la operación con este enlace. Pide otro desde la app.';
}

// Enlaces de los correos de la cuenta: confirmar el registro, cambiar la contraseña o el correo.
// En la web los lee Supabase de la dirección; en la app Android llegan desde el sistema (serieverse://auth).
export default function AuthLinkHandler() {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [password, setPassword] = useState('');
  const [ver, setVer] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') setEstado({ tipo: 'nueva' });
    });

    if (/type=recovery/.test(hashInicial)) setEstado({ tipo: 'nueva' });
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const errorWeb = hash.get('error_description');
    if (errorWeb) {
      setEstado({ tipo: 'error', texto: errorDeEnlace(errorWeb) });
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }

    const recibir = async (texto: string) => {
      const p = new URLSearchParams(texto.replace(/^[#?]/, ''));
      const err = p.get('error_description') ?? p.get('error');
      if (err) {
        setEstado({ tipo: 'error', texto: errorDeEnlace(err) });
        return;
      }
      const code = p.get('code');
      const at = p.get('access_token');
      const rt = p.get('refresh_token');
      const { error } = code
        ? await supabase.auth.exchangeCodeForSession(code)
        : at && rt
        ? await supabase.auth.setSession({ access_token: at, refresh_token: rt })
        : { error: new Error('sin datos') };
      if (error) {
        setEstado({ tipo: 'error', texto: errorDeEnlace(error.message) });
        return;
      }
      const tipo = p.get('type');
      setEstado({ tipo: tipo === 'recovery' ? 'nueva' : tipo === 'email_change' ? 'correo' : 'confirmada' });
    };
    window.enlaceDeSesion = (texto) => void recibir(texto);
    if (window.__svEnlacePendiente) {
      const pendiente = window.__svEnlacePendiente;
      window.__svEnlacePendiente = undefined;
      void recibir(pendiente);
    }
    return () => {
      data.subscription.unsubscribe();
      window.enlaceDeSesion = undefined;
    };
  }, []);

  if (!estado) return null;
  const cerrar = () => {
    setEstado(null);
    setPassword('');
    setFallo(null);
  };

  const guardar = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (password.length < 6) {
      setFallo('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    setGuardando(true);
    setFallo(null);
    const { error } = await supabase.auth.updateUser({ password });
    setGuardando(false);
    if (error) setFallo(/same password/i.test(error.message) ? 'La nueva contraseña debe ser distinta a la anterior.' : 'No se pudo guardar. Inténtalo de nuevo.');
    else setEstado({ tipo: 'hecho' });
  };

  if (estado.tipo === 'nueva') {
    return (
      <Modal title="Nueva contraseña" onClose={cerrar} maxWidth="max-w-md">
        <form onSubmit={guardar} className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">Escribe la contraseña que quieres usar a partir de ahora.</p>
          <div className="relative">
            <input
              type={ver ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              placeholder="Mínimo 6 caracteres"
              className={inputClass}
              autoFocus
            />
            <button
              type="button"
              onClick={() => setVer((v) => !v)}
              aria-label={ver ? 'Ocultar contraseña' : 'Ver contraseña'}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-400 hover:text-slate-600"
            >
              {ver ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {fallo && <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{fallo}</p>}
          <button
            type="submit"
            disabled={guardando}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-pastel-accent py-3 text-sm font-bold text-white transition hover:bg-pastel-accentHover disabled:opacity-60"
          >
            {guardando && <Loader2 className="h-4 w-4 animate-spin" />}
            Guardar contraseña
          </button>
        </form>
      </Modal>
    );
  }

  const textos: Record<string, [string, string]> = {
    confirmada: ['Cuenta confirmada', 'Ya has entrado en SerieVerse.'],
    correo: ['Correo cambiado', 'A partir de ahora entrarás con la nueva dirección.'],
    hecho: ['Contraseña cambiada', 'Ya puedes usarla para entrar.'],
    error: ['Enlace no válido', estado.tipo === 'error' ? estado.texto : ''],
  };
  const [titulo, texto] = textos[estado.tipo];
  return (
    <Modal title={titulo} onClose={cerrar} maxWidth="max-w-md">
      <div className="space-y-4">
        <p className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300">
          {estado.tipo !== 'error' && <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />}
          {texto}
        </p>
        <button type="button" onClick={cerrar} className="w-full rounded-xl bg-pastel-accent py-3 text-sm font-bold text-white transition hover:bg-pastel-accentHover">
          {estado.tipo === 'error' ? 'Cerrar' : 'Continuar'}
        </button>
      </div>
    </Modal>
  );
}
