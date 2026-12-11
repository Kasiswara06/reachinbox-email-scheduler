import type { EmailStatus } from '@reachinbox/shared';

const STATUS_STYLES: Record<EmailStatus, string> = {
  PENDING: 'bg-slate-100 text-slate-700 border-slate-200',
  QUEUED: 'bg-sky-50 text-sky-700 border-sky-200',
  PROCESSING: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  RESCHEDULED: 'bg-amber-50 text-amber-800 border-amber-200',
  SENT: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  FAILED: 'bg-rose-50 text-rose-700 border-rose-200',
  CANCELLED: 'bg-zinc-100 text-zinc-600 border-zinc-200',
};

export function StatusBadge({ status }: { status: EmailStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  );
}
