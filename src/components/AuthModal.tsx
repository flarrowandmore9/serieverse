import { useState, type FormEvent } from 'react';
import { Loader2, Eye, EyeOff } from 'lucide-react';
import Modal from '@/components/Modal';
import { authRedirect, supabase, traspasarCuentaAnterior } from '@/lib/supabase';

type AuthModalProps = {
  onClose: () => void;
};

type Mode = 'login' | 'register';

function translateAuthError(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'Correo o contraseña incorrectos.';
  if (/already registered/i.test(message)) return 'Ya existe una cuenta con este correo.';
  if (/at least 6/i.test(message)) return 'La contraseña debe tener al menos 6 caracteres.';
  if (/not confirmed/i.test(message)) return 'Antes de entrar, confirma tu cuenta con el enlace que te enviamos por correo.';
  if (/rate limit|too many/i.test(message)) return 'Se han enviado demasiados correos. Espera un rato y vuelve a intentarlo.';
  return 'No se pudo completar la operación. Inténtalo de nuevo.';
}

const inputClass =
  'w-full rounded-xl border border-slate-200 bg-pastel-cream px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-pastel-accent focus:outline-none focus:ring-2 focus:ring-pastel-accent/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';

export default function AuthModal({ onClose }: AuthModalProps) {
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  
  // Estado para alternar ver u ocultar contraseña
  const [showPassword, setShowPassword] = useState(false);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);

    if (mode === 'login') {
      let { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      // Cuenta de la versión anterior que aún no ha entrado aquí: se traspasa y se vuelve a intentar.
      if (signInError && /invalid login credentials/i.test(signInError.message) && (await traspasarCuentaAnterior(email.trim(), password))) {
        ({ error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password }));
      }
      setSubmitting(false);
      if (signInError) {
        setError(translateAuthError(signInError.message));
        return;
      }
      onClose();
      return;
    }

    // Quien ya tenía cuenta en la versión anterior conserva la suya (con sus listas) en vez de crear otra.
    if (await traspasarCuentaAnterior(email.trim(), password)) {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      setSubmitting(false);
      if (signInError) {
        setError(translateAuthError(signInError.message));
        return;
      }
      onClose();
      return;
    }

    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { name: name.trim() }, emailRedirectTo: authRedirect() },
    });
    setSubmitting(false);
    if (signUpError) {
      setError(translateAuthError(signUpError.message));
      return;
    }
    if (!data.session) {
      setNotice('Te hemos enviado un correo. Abre el enlace para confirmar tu cuenta y después inicia sesión.');
      setMode('login');
      return;
    }
    onClose();
  };

  // Función para solicitar el cambio de contraseña
  const handleForgotPassword = async () => {
    if (!email.trim()) {
      setError('Por favor, introduce tu correo electrónico primero.');
      return;
    }
    try {
      setError(null);
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: authRedirect(),
      });
      if (resetError) throw resetError;
      setNotice('Correo enviado. Revisa tu bandeja de entrada para cambiar la contraseña.');
    } catch (err: any) {
      setError('No se pudo enviar el correo de recuperación.');
    }
  };

  return (
    <Modal title={mode === 'login' ? 'Iniciar sesión' : 'Crear cuenta'} onClose={onClose} maxWidth="max-w-md">
      <div className="space-y-5">
        <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-sm font-semibold dark:bg-slate-800">
          <button
            type="button"
            onClick={() => switchMode('login')}
            className={`rounded-lg py-2 transition ${mode === 'login' ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-slate-500 hover:text-slate-800'}`}
          >
            Iniciar sesión
          </button>
          <button
            type="button"
            onClick={() => switchMode('register')}
            className={`rounded-lg py-2 transition ${mode === 'register' ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-slate-500 hover:text-slate-800'}`}
          >
            Crear cuenta
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <label className="block space-y-1.5">
              <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">Nombre</span>
              <input required value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={inputClass} placeholder="Tu nombre" />
            </label>
          )}
          
          <label className="block space-y-1.5">
            <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">Correo electrónico</span>
            <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="correo@ejemplo.com" />
          </label>

          {/* Campo de Contraseña con botón de Ver/Ocultar */}
          <div className="space-y-1.5">
            <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">Contraseña</span>
            <div className="relative">
              <input
                required
                type={showPassword ? 'text' : 'password'}
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${inputClass} pr-10`}
                placeholder="Mínimo 6 caracteres"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                title={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            {/* Enlace de ¿Has olvidado tu contraseña? (Solo aparece en modo login) */}
            {mode === 'login' && (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  className="text-xs font-medium text-pastel-600 dark:text-pastel-400 hover:underline"
                >
                  ¿Has olvidado tu contraseña?
                </button>
              </div>
            )}
          </div>

          {error && <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{error}</p>}
          {notice && <p className="rounded-xl bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">{notice}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-pastel-accent py-3 text-sm font-bold text-white transition hover:bg-pastel-accentHover disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === 'login' ? 'Entrar' : 'Crear mi cuenta'}
          </button>
        </form>
      </div>
    </Modal>
  );
}