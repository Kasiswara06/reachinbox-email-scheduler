import type { SenderDTO } from '@reachinbox/shared';
import { Loader2, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api/client';

interface SendersModalProps {
  open: boolean;
  senders: SenderDTO[];
  defaultHourlyLimit: number;
  onClose: () => void;
  onUpdated: () => void;
}

export function SendersModal({
  open,
  senders,
  defaultHourlyLimit,
  onClose,
  onUpdated,
}: SendersModalProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [smtpHost, setSmtpHost] = useState('smtp.ethereal.email');
  const [smtpPort, setSmtpPort] = useState(587);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [hourlyLimit, setHourlyLimit] = useState(defaultHourlyLimit);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.createSender({
        name: name.trim(),
        email: email.trim(),
        smtpHost: smtpHost.trim() || undefined,
        smtpPort,
        smtpUser: smtpUser.trim() || undefined,
        smtpPass: smtpPass || undefined,
        hourlyLimit,
      });
      setName('');
      setEmail('');
      setSmtpUser('');
      setSmtpPass('');
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create sender');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await api.deleteSender(id);
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove sender');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Manage Senders</h3>
            <p className="text-xs text-slate-500">
              Configure multiple Ethereal / SMTP sender identities with per-sender hourly caps
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 max-h-[80vh] overflow-y-auto">
          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Active Senders ({senders.length})
            </h4>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {senders.map((s) => (
                <div key={s.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-slate-900">
                      {s.name}{' '}
                      {s.isDefault && (
                        <span className="ml-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 border border-emerald-200">
                          Default
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">
                      {s.email} • {s.smtpHost}:{s.smtpPort} • {s.hourlyLimit}/hr
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelete(s.id)}
                    className="rounded-lg p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                    title="Deactivate sender"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
              {senders.length === 0 && (
                <div className="px-4 py-6 text-center text-sm text-slate-500">
                  No senders configured yet.
                </div>
              )}
            </div>
          </div>

          <form onSubmit={handleAdd} className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <h4 className="text-sm font-semibold text-slate-900">Add New Sender</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Sender Name (e.g., Alex Outreach)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <input
                type="email"
                placeholder="Sender Email (e.g., alex@ethereal.email)"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="SMTP Host"
                value={smtpHost}
                onChange={(e) => setSmtpHost(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  placeholder="Port"
                  value={smtpPort}
                  onChange={(e) => setSmtpPort(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  placeholder="Hourly Limit"
                  min={1}
                  value={hourlyLimit}
                  onChange={(e) => setHourlyLimit(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <input
                type="text"
                placeholder="SMTP Username (optional, uses .env default if blank)"
                value={smtpUser}
                onChange={(e) => setSmtpUser(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <input
                type="password"
                placeholder="SMTP Password (optional)"
                value={smtpPass}
                onChange={(e) => setSmtpPass(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 text-sm font-medium disabled:opacity-50"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                <span>Add Sender</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
