import type { PaginatedResponse, ScheduledEmailDTO, SenderDTO } from '@reachinbox/shared';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Inbox,
  RefreshCw,
  Search,
  AlertTriangle,
} from 'lucide-react';
import { StatusBadge } from './StatusBadge';

interface EmailsTableProps {
  mode: 'scheduled' | 'sent';
  data: PaginatedResponse<ScheduledEmailDTO> | null;
  senders: SenderDTO[];
  loading: boolean;
  error: string | null;
  search: string;
  statusFilter: string;
  senderFilter: string;
  page: number;
  onSearchChange: (val: string) => void;
  onStatusFilterChange: (val: string) => void;
  onSenderFilterChange: (val: string) => void;
  onPageChange: (page: number) => void;
  onRefresh: () => void;
  onSelectEmail: (email: ScheduledEmailDTO) => void;
}

export function EmailsTable({
  mode,
  data,
  senders,
  loading,
  error,
  search,
  statusFilter,
  senderFilter,
  page,
  onSearchChange,
  onStatusFilterChange,
  onSenderFilterChange,
  onPageChange,
  onRefresh,
  onSelectEmail,
}: EmailsTableProps) {
  const statusOptions =
    mode === 'scheduled'
      ? [
          { value: '', label: 'All Scheduled' },
          { value: 'PENDING', label: 'Pending' },
          { value: 'QUEUED', label: 'Queued' },
          { value: 'PROCESSING', label: 'Processing' },
          { value: 'RESCHEDULED', label: 'Rescheduled (Rate Limited)' },
        ]
      : [
          { value: '', label: 'All Sent & Failed' },
          { value: 'SENT', label: 'Sent' },
          { value: 'FAILED', label: 'Failed' },
        ];

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      {/* Filter Toolbar */}
      <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search recipient, subject, or sender..."
              className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            {statusOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={senderFilter}
            onChange={(e) => onSenderFilterChange(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="">All Senders</option>
            {senders.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.email})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          {data?.source && (
            <span className="text-[11px] text-slate-400 hidden sm:inline">
              Search engine: {data.source}
            </span>
          )}
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700 transition"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="m-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500 border-b border-slate-200">
            <tr>
              <th className="px-5 py-3.5 font-semibold">Recipient</th>
              <th className="px-5 py-3.5 font-semibold">Subject</th>
              <th className="px-5 py-3.5 font-semibold">Sender</th>
              <th className="px-5 py-3.5 font-semibold">
                {mode === 'scheduled' ? 'Scheduled Time' : 'Sent / Failed Time'}
              </th>
              <th className="px-5 py-3.5 font-semibold">Status</th>
              <th className="px-5 py-3.5 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && !data ? (
              Array.from({ length: 5 }).map((_, idx) => (
                <tr key={idx} className="animate-pulse">
                  <td className="px-5 py-4">
                    <div className="h-4 bg-slate-200 rounded w-40" />
                  </td>
                  <td className="px-5 py-4">
                    <div className="h-4 bg-slate-200 rounded w-48" />
                  </td>
                  <td className="px-5 py-4">
                    <div className="h-4 bg-slate-200 rounded w-32" />
                  </td>
                  <td className="px-5 py-4">
                    <div className="h-4 bg-slate-200 rounded w-36" />
                  </td>
                  <td className="px-5 py-4">
                    <div className="h-5 bg-slate-200 rounded-full w-20" />
                  </td>
                  <td className="px-5 py-4 text-right">
                    <div className="h-4 bg-slate-200 rounded w-16 ml-auto" />
                  </td>
                </tr>
              ))
            ) : data && data.items.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-16 text-center">
                  <div className="flex flex-col items-center justify-center text-slate-500">
                    <Inbox className="h-10 w-10 text-slate-300 mb-3" />
                    <p className="font-medium text-slate-700">
                      {mode === 'scheduled' ? 'No scheduled emails found' : 'No sent emails yet'}
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      {search || statusFilter || senderFilter
                        ? 'Try clearing your search or filters.'
                        : 'Click "Compose New Email" to schedule your first batch.'}
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              data?.items.map((item) => {
                const timestamp =
                  mode === 'scheduled'
                    ? item.scheduledAt
                    : item.sentAt || item.failedAt || item.updatedAt;
                const wasRescheduled =
                  item.status === 'RESCHEDULED' ||
                  item.scheduledAt !== item.originalScheduledAt;

                return (
                  <tr
                    key={item.id}
                    onClick={() => onSelectEmail(item)}
                    className="hover:bg-slate-50/80 cursor-pointer transition"
                  >
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-slate-900">{item.recipientEmail}</div>
                      {item.recipientName && (
                        <div className="text-xs text-slate-500">{item.recipientName}</div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 max-w-xs truncate text-slate-700">{item.subject}</td>
                    <td className="px-5 py-3.5">
                      <div className="text-slate-800">{item.senderName}</div>
                      <div className="text-xs text-slate-400">{item.senderEmail}</div>
                    </td>
                    <td className="px-5 py-3.5 text-slate-600 whitespace-nowrap">
                      <div>{new Date(timestamp).toLocaleString()}</div>
                      {mode === 'scheduled' && wasRescheduled && (
                        <div className="text-[11px] text-amber-600">
                          Originally: {new Date(item.originalScheduledAt).toLocaleTimeString()}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={item.status} />
                    </td>
                    <td
                      className="px-5 py-3.5 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-2">
                        {item.etherealPreviewUrl && (
                          <a
                            href={item.etherealPreviewUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 px-2.5 py-1 text-xs font-medium"
                          >
                            <span>Preview</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onSelectEmail(item)}
                          className="rounded-md border border-slate-200 hover:bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700"
                        >
                          Details
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {data && data.total > 0 && (
        <div className="px-5 py-3.5 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600 bg-slate-50/40">
          <div>
            Showing page <span className="font-semibold">{data.page}</span> of{' '}
            <span className="font-semibold">{data.totalPages}</span> ({data.total} total)
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              disabled={page >= data.totalPages}
              onClick={() => onPageChange(page + 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium hover:bg-slate-50 disabled:opacity-40"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
