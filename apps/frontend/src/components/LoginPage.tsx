import { MailCheck, ShieldCheck, Clock, Activity } from 'lucide-react';
import { api } from '../api/client';

interface LoginPageProps {
  authError: string | null;
}

export function LoginPage({ authError }: LoginPageProps) {
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-11 w-11 rounded-xl bg-emerald-600 flex items-center justify-center text-white shadow-sm">
            <MailCheck className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">ReachInbox Scheduler</h1>
            <p className="text-xs text-slate-500">Distributed Email Job Engine</p>
          </div>
        </div>

        <p className="text-sm text-slate-600 mb-6 leading-relaxed">
          Schedule high-volume outreach campaigns backed by BullMQ delayed queues, distributed
          per-sender hourly rate limits, Ethereal SMTP delivery, Elasticsearch search, and real-time
          Slack alerts.
        </p>

        {authError && (
          <div className="mb-5 rounded-lg bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
            Authentication error: {authError}
          </div>
        )}

        <a
          href={api.getGoogleLoginUrl()}
          className="w-full inline-flex items-center justify-center gap-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-medium px-4 py-3 text-sm transition shadow-sm"
        >
          <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#EA4335"
              d="M12 5c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 1.09 14.97 0 12 0 7.31 0 3.26 2.69 1.29 6.61l3.67 2.84C5.83 6.86 8.66 5 12 5z"
            />
            <path
              fill="#4285F4"
              d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.44c-.28 1.48-1.12 2.74-2.38 3.58l3.67 2.84c2.15-1.98 3.76-4.91 3.76-8.66z"
            />
            <path
              fill="#FBBC05"
              d="M4.96 14.55A7.12 7.12 0 0 1 4.58 12c0-.89.15-1.75.38-2.55L1.29 6.61A11.97 11.97 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l3.67-2.84z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.67-2.84c-1.08.72-2.45 1.15-4.26 1.15-3.34 0-6.17-2.25-7.18-5.28l-3.67 2.84C3.26 21.31 7.31 24 12 24z"
            />
          </svg>
          Continue with Google
        </a>

        <div className="mt-6 pt-5 border-t border-slate-100 grid grid-cols-3 gap-2 text-center text-xs text-slate-500">
          <div className="flex flex-col items-center gap-1">
            <Clock className="h-4 w-4 text-emerald-600" />
            <span>BullMQ Delayed</span>
          </div>
          <div className="flex flex-col items-center gap-1">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>Rate Limited</span>
          </div>
          <div className="flex flex-col items-center gap-1">
            <Activity className="h-4 w-4 text-emerald-600" />
            <span>Bull Board</span>
          </div>
        </div>
      </div>
    </div>
  );
}
