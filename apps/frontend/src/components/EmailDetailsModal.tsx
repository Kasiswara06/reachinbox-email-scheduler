import type { ScheduledEmailDTO } from '@reachinbox/shared';
import { Clock, ExternalLink, Loader2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { StatusBadge } from './StatusBadge';

interface EmailDetailsModalProps {
  emailId: string | null;
  onClose: () => void;
}

export function EmailDetailsModal({ emailId, onClose }: EmailDetailsModalProps) {
  const [detail, setDetail] = useState<ScheduledEmailDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!emailId) {
      setDetail(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    api
      .getEmailById(emailId)
      .then((res) => {
        if (!cancelled) setDetail(res.email);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load details');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [emailId]);

  if (!emailId) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <h3 className="text-base font-semibold text-slate-900">Email Job Details</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 max-h-[78vh] overflow-y-auto space-y-5">
          {loading ? (
            <div className="py-12 flex items-center justify-center text-slate-500 gap-2">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span>Loading email details...</span>
            </div>
          ) : error ? (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-sm text-rose-700">
              {error}
            </div>
          ) : detail ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h4 className="text-lg font-semibold text-slate-900">{detail.subject}</h4>
                  <p className="text-sm text-slate-500 mt-0.5">
                    To: <span className="font-medium text-slate-800">{detail.recipientEmail}</span>
                    {detail.recipientName ? ` (${detail.recipientName})` : ''}
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    From: {detail.senderName} &lt;{detail.senderEmail}&gt;
                  </p>
                </div>
                <StatusBadge status={detail.status} />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 rounded-xl p-3.5 border border-slate-200">
                <div>
                  <div className="text-slate-400">Scheduled At</div>
                  <div className="font-medium text-slate-800 mt-0.5">
                    {new Date(detail.scheduledAt).toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Sent / Failed At</div>
                  <div className="font-medium text-slate-800 mt-0.5">
                    {detail.sentAt
                      ? new Date(detail.sentAt).toLocaleString()
                      : detail.failedAt
                        ? new Date(detail.failedAt).toLocaleString()
                        : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Attempts</div>
                  <div className="font-medium text-slate-800 mt-0.5">
                    {detail.attempts} / {detail.maxAttempts}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">BullMQ Job ID</div>
                  <div className="font-mono text-[11px] text-slate-700 mt-0.5 truncate">
                    {detail.bullmqJobId ?? '—'}
                  </div>
                </div>
              </div>

              {detail.etherealPreviewUrl && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 flex items-center justify-between gap-3">
                  <div className="text-xs text-emerald-900">
                    <div className="font-semibold">Ethereal SMTP Message Delivered</div>
                    <div className="font-mono text-[11px] text-emerald-700 mt-0.5">
                      Message-ID: {detail.messageId}
                    </div>
                  </div>
                  <a
                    href={detail.etherealPreviewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-medium shrink-0"
                  >
                    <span>Open Ethereal Preview</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}

              {detail.errorMessage && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-xs text-rose-800">
                  <div className="font-semibold mb-1">Delivery Error</div>
                  <div className="font-mono">{detail.errorMessage}</div>
                </div>
              )}

              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Email Body
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-800 whitespace-pre-wrap max-h-48 overflow-y-auto">
                  {detail.body}
                </div>
              </div>

              {detail.events && detail.events.length > 0 && (
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                    Audit Event Timeline
                  </div>
                  <div className="space-y-2">
                    {detail.events.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-start gap-2.5 text-xs border-l-2 border-emerald-400 pl-3 py-1"
                      >
                        <Clock className="h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0" />
                        <div>
                          <div className="font-semibold text-slate-800">{ev.eventType}</div>
                          {ev.message && <div className="text-slate-600">{ev.message}</div>}
                          <div className="text-[11px] text-slate-400">
                            {new Date(ev.createdAt).toLocaleString()}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
