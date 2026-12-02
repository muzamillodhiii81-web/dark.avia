import { useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase';
import { WELCOME_TOKENS } from '../lib/billing';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
}

export function AuthModal({ open, onClose }: AuthModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  async function handleGoogleLogin() {
    setError('');
    setBusy(true);
    try {
      await signInWithGoogle();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to complete sign-in.';
      if (msg.includes('popup-closed-by-user')) {
        setError('Sign-in popup was closed before finishing. Please try again.');
      } else if (msg.includes('popup-blocked')) {
        setError('Your browser blocked the sign-in popup. Allow popups for this site and retry.');
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="relative w-full max-w-md rounded-2xl border border-white/15 bg-[#151226] p-6 sm:p-7 shadow-2xl space-y-5">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign-in dialog"
          className="absolute top-4 right-4 p-2 rounded-lg text-[#aca9c5] hover:text-white hover:bg-white/10 transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="space-y-1.5 pr-8">
          <h2 id="auth-modal-title" className="font-display text-2xl font-extrabold text-white">
            Sign in to Dark Avia Rich
          </h2>
          <p className="text-sm text-[#aca9c5] leading-relaxed">
            Access your synced token wallet, unlock next-round signals, and manage monthly or annual plans.
          </p>
        </div>

        <ul className="space-y-2.5 text-xs text-[#d8d3eb] bg-[#0f0e1d] rounded-xl border border-white/10 p-4">
          <li className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#2be9b5] shrink-0" aria-hidden="true" />
            <span>New accounts receive {WELCOME_TOKENS} starter tokens immediately</span>
          </li>
          <li className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#2be9b5] shrink-0" aria-hidden="true" />
            <span>Subscriptions start at $30/mo · Save 20% on annual plans</span>
          </li>
          <li className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#2be9b5] shrink-0" aria-hidden="true" />
            <span>Global credit & debit card payments powered by Stripe</span>
          </li>
        </ul>

        {error && (
          <p className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={handleGoogleLogin}
          className="w-full h-11 rounded-xl text-sm font-bold text-white border border-[#ff5a89] bg-gradient-to-b from-[#e94477] to-[#970d38] hover:brightness-110 transition flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.48-1.7 4.35-5.27 4.35-3.17 0-5.76-2.63-5.76-5.87s2.59-5.87 5.76-5.87c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.1 14.69 3.2 12.17 3.2 7.21 3.2 3.2 7.21 3.2 12.5s4.01 9.3 8.97 9.3c5.18 0 8.61-3.64 8.61-8.77 0-.59-.06-1.04-.14-1.48l.71-.45z"
            />
          </svg>
          {busy ? 'Opening Google Sign-In...' : 'Continue with Google'}
        </button>
      </div>
    </div>
  );
}
