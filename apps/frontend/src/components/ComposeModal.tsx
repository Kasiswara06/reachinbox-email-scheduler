import {
  MAX_UPLOAD_BYTES,
  parseRecipientContent,
  type CsvParseResult,
  type ParsedRecipient,
  type SenderDTO,
} from '@reachinbox/shared';
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Send,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';

interface ComposeModalProps {
  open: boolean;
  senders: SenderDTO[];
  defaultMinDelayMs: number;
  defaultHourlyLimit: number;
  onClose: () => void;
  onScheduled: (message: string) => void;
  onOpenSenders: () => void;
}

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function ComposeModal({
  open,
  senders,
  defaultMinDelayMs,
  defaultHourlyLimit,
  onClose,
  onScheduled,
  onOpenSenders,
}: ComposeModalProps) {
  const defaultSender = senders.find((s) => s.isDefault) ?? senders[0];

  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [senderId, setSenderId] = useState(defaultSender?.id ?? '');
  const [startTimeLocal, setStartTimeLocal] = useState(() =>
    toLocalDateTimeInput(new Date(Date.now() + 60_000)),
  );
  const [delaySeconds, setDelaySeconds] = useState(() =>
    Math.max(1, Math.round(defaultMinDelayMs / 1000)),
  );
  const [hourlyLimit, setHourlyLimit] = useState(
    () => defaultSender?.hourlyLimit ?? defaultHourlyLimit,
  );
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());

  const [manualEmails, setManualEmails] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [parseResult, setParseResult] = useState<CsvParseResult | null>(null);
  const [recipients, setRecipients] = useState<ParsedRecipient[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showInvalidDetails, setShowInvalidDetails] = useState(false);

  useEffect(() => {
    if (open) {
      const def = senders.find((s) => s.isDefault) ?? senders[0];
      if (!senderId && def) {
        setSenderId(def.id);
        setHourlyLimit(def.hourlyLimit);
      }
    }
  }, [open, senders, senderId]);

  if (!open) return null;

  const handleSenderChange = (nextId: string) => {
    setSenderId(nextId);
    const selected = senders.find((s) => s.id === nextId);
    if (selected) {
      setHourlyLimit(selected.hourlyLimit);
    }
  };

  const handleFileUpload = async (file: File) => {
    setError(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setError(`File size exceeds ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB limit.`);
      return;
    }

    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.csv') && !lower.endsWith('.txt')) {
      setError('Only .csv and .txt files are supported.');
      return;
    }

    setUploading(true);
    setFileName(file.name);
    try {
      const parsed = await api.parseUpload(file);
      setParseResult(parsed);
      setRecipients(parsed.validRecipients);
      if (parsed.validRecipients.length === 0) {
        setError('No valid email addresses were detected in the uploaded file.');
      }
    } catch (err) {
      setParseResult(null);
      setRecipients([]);
      setError(err instanceof Error ? err.message : 'Failed to parse file');
    } finally {
      setUploading(false);
    }
  };

  const handleApplyManualEmails = () => {
    setError(null);
    if (!manualEmails.trim()) return;
    try {
      const parsed = parseRecipientContent(manualEmails);
      setParseResult(parsed);
      setRecipients(parsed.validRecipients);
      setFileName('Manual Input');
      if (parsed.validRecipients.length === 0) {
        setError('No valid email addresses found in manual input.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse recipients');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!senderId) {
      setError('Please select or create a sender account first.');
      return;
    }
    if (!subject.trim()) {
      setError('Email subject is required.');
      return;
    }
    if (!body.trim()) {
      setError('Email body is required.');
      return;
    }
    if (recipients.length === 0) {
      setError('Please upload a CSV/TXT file or add at least one valid recipient.');
      return;
    }

    const parsedDate = new Date(startTimeLocal);
    if (Number.isNaN(parsedDate.getTime())) {
      setError('Please provide a valid start date and time.');
      return;
    }

    const delayBetweenEmailsMs = Math.round(delaySeconds * 1000);
    if (delayBetweenEmailsMs < defaultMinDelayMs) {
      setError(
        `Delay between emails must be at least ${defaultMinDelayMs / 1000}s (configured minimum).`,
      );
      return;
    }

    setSubmitting(true);
    try {
      const result = await api.scheduleEmails({
        subject: subject.trim(),
        body: body.trim(),
        recipients,
        senderId,
        startTime: parsedDate.toISOString(),
        delayBetweenEmailsMs,
        hourlyLimit,
        idempotencyKey: idempotencyKey.trim(),
      });

      const msg = result.deduplicated
        ? `Idempotency key matched existing campaign (${result.campaign.totalRecipients} recipients). No duplicate jobs created.`
        : `Scheduled ${result.campaign.totalRecipients} email(s) starting ${parsedDate.toLocaleString()}.`;

      // Reset form for next compose
      setSubject('');
      setBody('');
      setRecipients([]);
      setParseResult(null);
      setFileName(null);
      setManualEmails('');
      setIdempotencyKey(crypto.randomUUID());
      onScheduled(msg);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Failed to schedule campaign');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-8">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Compose & Schedule Campaign</h2>
            <p className="text-xs text-slate-500">
              Jobs persist in PostgreSQL & BullMQ/Redis with distributed rate limiting
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700 flex items-start gap-2.5">
              <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Sender & Timing */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-sm font-medium text-slate-700">Sender Account</label>
                <button
                  type="button"
                  onClick={onOpenSenders}
                  className="text-xs font-medium text-emerald-600 hover:text-emerald-700"
                >
                  + Manage Senders
                </button>
              </div>
              <select
                value={senderId}
                onChange={(e) => handleSenderChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              >
                {senders.length === 0 && <option value="">No active senders</option>}
                {senders.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.email})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Start Date & Time
              </label>
              <input
                type="datetime-local"
                value={startTimeLocal}
                onChange={(e) => setStartTimeLocal(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Delay Between Emails (sec)
              </label>
              <input
                type="number"
                min={Math.ceil(defaultMinDelayMs / 1000)}
                max={3600}
                value={delaySeconds}
                onChange={(e) => setDelaySeconds(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
              <p className="mt-1 text-xs text-slate-400">
                Min enforced: {defaultMinDelayMs / 1000}s
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Hourly Limit (per sender)
              </label>
              <input
                type="number"
                min={1}
                max={100000}
                value={hourlyLimit}
                onChange={(e) => setHourlyLimit(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
              <p className="mt-1 text-xs text-slate-400">Excess auto-reschedules to next hour</p>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Idempotency Key
              </label>
              <input
                type="text"
                value={idempotencyKey}
                onChange={(e) => setIdempotencyKey(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
              <p className="mt-1 text-xs text-slate-400">Prevents duplicate submissions</p>
            </div>
          </div>

          {/* Subject & Body */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Subject</label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g., Quick question about Q1 outbound scaling"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Email Body (Plain text or HTML)
            </label>
            <textarea
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Hi there,&#10;&#10;We noticed your team is scaling outbound..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              required
            />
          </div>

          {/* CSV / TXT Upload & Recipient Preview */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                <span className="text-sm font-medium text-slate-800">
                  Recipients (CSV / TXT Upload)
                </span>
              </div>
              {recipients.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-xs font-semibold">
                  <Users className="h-3.5 w-3.5" />
                  {recipients.length} valid recipient{recipients.length === 1 ? '' : 's'}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-white hover:border-emerald-500 px-4 py-5 cursor-pointer transition">
                {uploading ? (
                  <Loader2 className="h-6 w-6 text-emerald-600 animate-spin mb-1" />
                ) : (
                  <Upload className="h-6 w-6 text-slate-400 mb-1" />
                )}
                <span className="text-xs font-medium text-slate-700">
                  {fileName ? `Selected: ${fileName}` : 'Click to upload .csv or .txt'}
                </span>
                <span className="text-[11px] text-slate-400 mt-0.5">
                  Max {MAX_UPLOAD_BYTES / (1024 * 1024)} MB • Deduplicated automatically
                </span>
                <input
                  type="file"
                  accept=".csv,.txt,text/csv,text/plain"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFileUpload(f);
                  }}
                />
              </label>

              <div className="flex flex-col gap-2">
                <textarea
                  rows={2}
                  value={manualEmails}
                  onChange={(e) => setManualEmails(e.target.value)}
                  placeholder="Or paste emails (comma or newline separated)..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <button
                  type="button"
                  onClick={handleApplyManualEmails}
                  className="self-end rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 transition"
                >
                  Parse Pasted Emails
                </button>
              </div>
            </div>

            {parseResult && (
              <div className="space-y-2 pt-2 border-t border-slate-200">
                <div className="flex flex-wrap gap-3 text-xs">
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Valid: {parseResult.validRecipients.length}
                  </span>
                  <span className="text-amber-700">
                    Duplicates removed: {parseResult.duplicateCount}
                  </span>
                  <span className="text-rose-700">
                    Invalid rejected: {parseResult.invalidEntries.length}
                  </span>
                  {parseResult.invalidEntries.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowInvalidDetails((v) => !v)}
                      className="text-slate-600 underline"
                    >
                      {showInvalidDetails ? 'Hide invalid rows' : 'View invalid rows'}
                    </button>
                  )}
                </div>

                {showInvalidDetails && parseResult.invalidEntries.length > 0 && (
                  <div className="max-h-24 overflow-y-auto rounded-lg bg-rose-50 border border-rose-200 p-2 text-xs text-rose-800 space-y-0.5">
                    {parseResult.invalidEntries.slice(0, 20).map((inv, idx) => (
                      <div key={idx}>
                        Line {inv.line}: <span className="font-mono">{inv.raw}</span> — {inv.reason}
                      </div>
                    ))}
                  </div>
                )}

                {recipients.length > 0 && (
                  <div className="max-h-32 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 sticky top-0">
                        <tr>
                          <th className="px-3 py-1.5 font-medium">#</th>
                          <th className="px-3 py-1.5 font-medium">Email</th>
                          <th className="px-3 py-1.5 font-medium">Name</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {recipients.slice(0, 50).map((rec, i) => (
                          <tr key={rec.email}>
                            <td className="px-3 py-1 text-slate-400">{i + 1}</td>
                            <td className="px-3 py-1 font-mono text-slate-800">{rec.email}</td>
                            <td className="px-3 py-1 text-slate-600">{rec.name ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {recipients.length > 50 && (
                      <div className="px-3 py-1.5 text-[11px] text-slate-500 bg-slate-50 border-t border-slate-100">
                        Showing first 50 of {recipients.length} recipients
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || uploading || recipients.length === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-5 py-2 text-sm font-medium shadow-sm transition"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Scheduling...</span>
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  <span>
                    Schedule {recipients.length > 0 ? `${recipients.length} Email(s)` : 'Emails'}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
