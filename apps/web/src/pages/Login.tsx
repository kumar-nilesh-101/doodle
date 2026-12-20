import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { api, ApiError } from '../lib/api';
import { Button, Logo } from '../components/ui';

export function Login() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api('/login', { method: 'POST', json: { password } });
      navigate(params.get('next') ?? '/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not sign in');
    }
  };
  return (
    <main className="flex min-h-full items-center justify-center p-6">
      <form onSubmit={submit} className="flex w-full max-w-sm flex-col gap-4 rounded-2xl border border-line bg-panel p-7">
        <div className="flex items-center gap-2.5 text-lg font-bold">
          <Logo /> doodle
        </div>
        <label className="flex flex-col gap-1.5 text-sm text-muted">
          Password
          <input
            type="password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-11 rounded-[10px] border border-line bg-bg px-3 text-fg outline-none focus:border-accent"
          />
        </label>
        {error && <p className="m-0 text-sm text-fail">{error}</p>}
        <Button variant="primary" type="submit" className="h-11">
          Sign in
        </Button>
      </form>
    </main>
  );
}
