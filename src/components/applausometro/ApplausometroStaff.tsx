'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getStaffRole } from '@/lib/staff-access';
import Applausometro from './Applausometro';

type AccessState = 'checking' | 'allowed' | 'denied' | 'error';

export default function ApplausometroStaff() {
  const [state, setState] = useState<AccessState>('checking');

  useEffect(() => {
    let alive = true;
    let generation = 0;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const current = ++generation;
      if (!session) {
        setState('denied');
        return;
      }
      setTimeout(() => {
        void getStaffRole(supabase, session.user)
          .then((role) => {
            if (!alive || current !== generation) return;
            setState(role ? 'allowed' : 'denied');
          })
          .catch(() => {
            if (!alive || current !== generation) return;
            setState('error');
          });
      }, 0);
    });
    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, []);

  if (state === 'checking') {
    return (
      <p className="flex items-center gap-3 py-8 text-sm text-zinc-400" role="status">
        <Loader2 size={18} className="animate-spin" aria-hidden /> Verifica accesso staff…
      </p>
    );
  }

  if (state === 'error') {
    return (
      <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200" role="alert">
        Impossibile verificare l’accesso. Riprova tra poco.
      </p>
    );
  }

  if (state === 'denied') {
    return (
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-5 text-sm text-zinc-300">
        <p>Accesso riservato allo staff autorizzato.</p>
        <Link
          href="/login?next=%2Fdashboard%2Fapplausometro"
          className="mt-3 inline-block font-semibold text-[#ff914d] underline"
        >
          Accedi all’Area Staff
        </Link>
      </div>
    );
  }

  return <Applausometro />;
}
