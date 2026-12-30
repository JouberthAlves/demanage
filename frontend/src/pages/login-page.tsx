import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { isAxiosError } from 'axios';
import { toast } from 'sonner';

import { AuthCard, AuthLoading } from '@/components/auth/auth-card';
import { Button } from '@/components/ui/button';
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { getApiErrorMessage } from '@/lib/api-error';
import { loginRedirect } from '@/lib/login-redirect';
import { preloadDashboard } from '@/lib/page-loaders';
import { useAuthStore } from '@/stores/auth-store';

const TRANSIENT_MESSAGE =
  'A API não respondeu. Tenta de novo em alguns segundos.';

/** Timeouts, network drops and gateway errors: the request may not have reached the API. */
function isTransientFailure(err: unknown) {
  return (
    isAxiosError(err) &&
    (err.code === 'ECONNABORTED' ||
      err.code === 'ERR_NETWORK' ||
      err.response?.status === 504 ||
      err.response?.status === 502)
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const redirect = loginRedirect(location.state);
  const login = useAuthStore((state) => state.login);
  const trustedDeviceLogin = useAuthStore((state) => state.trustedDeviceLogin);
  const fetchMe = useAuthStore((state) => state.fetchMe);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const isLoading = useAuthStore((state) => state.isLoading);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetchMe();
    preloadDashboard();
  }, [fetchMe]);

  if (isLoading) return <AuthLoading />;

  if (isAuthenticated) {
    // The next page may still be downloading.
    return (
      <>
        <AuthLoading />
        <Navigate to={redirect} replace />
      </>
    );
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      await login(email.trim(), password);
      toast.success('Login realizado');
      navigate(redirect, { replace: true });
    } catch (err) {
      const message = isTransientFailure(err)
        ? TRANSIENT_MESSAGE
        : getApiErrorMessage(err, 'Não foi possível entrar');
      setError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTrustedDeviceLogin() {
    setError(null);
    setSubmitting(true);
    try {
      await trustedDeviceLogin(email.trim(), password);
      toast.success('Login realizado com dispositivo confiável');
      navigate(redirect, { replace: true });
    } catch (err) {
      const message = isTransientFailure(err)
        ? TRANSIENT_MESSAGE
        : getApiErrorMessage(err, 'Dispositivo não cadastrado ou credenciais inválidas');
      setError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthCard
      brandTitle='deManage'
      brandSubtitle='Suas finanças, no controle'
      glow='amber'
      title='Entrar'
      description='Acesse sua conta para continuar gerenciando suas finanças.'
      footer={
        <FieldDescription>
          Não tem conta?{' '}
          <Link to='/register' className='underline underline-offset-4'>
            Criar conta
          </Link>
        </FieldDescription>
      }
    >
      <form onSubmit={handleSubmit}>
        <FieldGroup>
          {error ? (
            <p role='alert' className='text-sm text-destructive'>
              {error}
            </p>
          ) : null}
          <Field>
            <FieldLabel htmlFor='login-email'>E-mail</FieldLabel>
            <Input
              id='login-email'
              type='email'
              autoComplete='email'
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </Field>
          <Field>
            <FieldLabel htmlFor='login-password'>Senha</FieldLabel>
            <Input
              id='login-password'
              type='password'
              autoComplete='current-password'
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <FieldDescription>
              <Link
                to='/recuperar-senha'
                className='underline underline-offset-4'
              >
                Esqueci minha senha
              </Link>
            </FieldDescription>
          </Field>
          <Button type='submit' className='w-full' disabled={submitting}>
            {submitting ? <Spinner data-icon='inline-start' /> : null}
            Entrar
          </Button>
          <Button type='button' variant='outline' className='w-full'
            disabled={submitting || !email.trim() || !password}
            onClick={() => void handleTrustedDeviceLogin()}>
            Entrar usando dispositivo confiável
          </Button>
          <FieldDescription>
            Para quando o login estiver bloqueado por excesso de tentativas.
            Precisa ter cadastrado este navegador no Perfil.
          </FieldDescription>
        </FieldGroup>
      </form>
    </AuthCard>
  );
}
