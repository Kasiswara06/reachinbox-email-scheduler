import type {
  PaginatedResponse,
  ScheduledEmailDTO,
  SenderDTO,
  SlackIntegrationDTO,
  UserDTO,
} from '@reachinbox/shared';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Hash,
  Loader2,
  MailCheck,
  Send,
  TimerReset,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, type EmailStatsResponse } from './api/client';
import { ComposeModal } from './components/ComposeModal';
import { EmailDetailsModal } from './components/EmailDetailsModal';
import { EmailsTable } from './components/EmailsTable';
import { Header } from './components/Header';
import { LoginPage } from './components/LoginPage';
import { SendersModal } from './components/SendersModal';

export function App() {
  const [authLoading, setAuthLoading] = useState(true);
  const [user, setUser] = useState<UserDTO | null>(null);
  const [defaults, setDefaults] = useState({
    minDelayBetweenEmailsMs: 2000,
    defaultHourlySenderLimit: 50,
    workerConcurrency: 5,
  });

  const [senders, setSenders] = useState<SenderDTO[]>([]);
  const [slack, setSlack] = useState<SlackIntegrationDTO | null>(null);
  const [slackBusy, setSlackBusy] = useState(false);

  const [activeTab, setActiveTab] = useState<'scheduled' | 'sent'>('scheduled');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [senderFilter, setSenderFilter] = useState('');
  const [page, setPage] = useState(1);

  const [emailsData, setEmailsData] = useState<PaginatedResponse<ScheduledEmailDTO> | null>(null);
  const [stats, setStats] = useState<EmailStatsResponse | null>(null);
  const [tableLoading, setTableLoading] = useState(false);
  const [tableError, setTableError] = useState<string | null>(null);

  const [composeOpen, setComposeOpen] = useState(false);
  const [sendersOpen, setSendersOpen] = useState(false);
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);

  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // Read OAuth redirect query params once
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get('auth_error') || params.get('slack_error') || params.get('error');
    const slackParam = params.get('slack');
    if (err) {
      setAuthError(err);
      setToast({ type: 'error', message: decodeURIComponent(err) });
    } else if (slackParam === 'connected') {
      setToast({ type: 'success', message: 'Slack workspace connected for rate-limit alerts!' });
    }
    if (params.toString()) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const loadSession = useCallback(async () => {
    setAuthLoading(true);
    try {
      const me = await api.getMe();
      setUser(me.user);
      setDefaults(me.defaults);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  const loadMetadata = useCallback(async () => {
    if (!user) return;
    try {
      const [sendersRes, slackRes, statsRes] = await Promise.all([
        api.getSenders(),
        api.getSlackStatus(),
        api.getEmailStats(),
      ]);
      setSenders(sendersRes.senders);
      setSlack(slackRes);
      setStats(statsRes);
    } catch {
      // Non-fatal metadata error
    }
  }, [user]);

  const loadEmails = useCallback(async () => {
    if (!user) return;
    setTableLoading(true);
    setTableError(null);
    try {
      const res = await api.getEmails({
        tab: activeTab,
        status: statusFilter || undefined,
        senderId: senderFilter || undefined,
        search: search || undefined,
        page,
        limit: 15,
      });
      setEmailsData(res);
    } catch (err) {
      setTableError(err instanceof Error ? err.message : 'Failed to load emails');
    } finally {
      setTableLoading(false);
    }
  }, [user, activeTab, statusFilter, senderFilter, search, page]);

  useEffect(() => {
    if (user) {
      void loadMetadata();
    }
  }, [user, loadMetadata]);

  useEffect(() => {
    if (user) {
      void loadEmails();
    }
  }, [user, loadEmails]);

  // Periodic live refresh for scheduled/sent transitions
  useEffect(() => {
    if (!user) return;
    const timer = setInterval(() => {
      void loadEmails();
      void loadMetadata();
    }, 10_000);
    return () => clearInterval(timer);
  }, [user, loadEmails, loadMetadata]);

  const handleTabChange = (tab: 'scheduled' | 'sent') => {
    setActiveTab(tab);
    setStatusFilter('');
    setPage(1);
  };

  const handleConnectSlack = async () => {
    setSlackBusy(true);
    try {
      const { url } = await api.getSlackConnectUrl();
      window.location.href = url;
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to initiate Slack OAuth',
      });
      setSlackBusy(false);
    }
  };

  const handleDisconnectSlack = async () => {
    setSlackBusy(true);
    try {
      await api.disconnectSlack();
      setSlack({
        connected: false,
        teamId: null,
        teamName: null,
        channelId: null,
        channelName: null,
        connectedAt: null,
      });
      setToast({ type: 'success', message: 'Slack workspace disconnected.' });
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to disconnect Slack',
      });
    } finally {
      setSlackBusy(false);
    }
  };

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
    setEmailsData(null);
    setStats(null);
  };

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 gap-2">
        <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
        <span className="text-sm font-medium">Loading ReachInbox workspace...</span>
      </div>
    );
  }

  if (!user) {
    return <LoginPage authError={authError} />;
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <Header
        user={user}
        slack={slack}
        slackBusy={slackBusy}
        onCompose={() => setComposeOpen(true)}
        onManageSenders={() => setSendersOpen(true)}
        onConnectSlack={() => void handleConnectSlack()}
        onDisconnectSlack={() => void handleDisconnectSlack()}
        onLogout={() => void handleLogout()}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {toast && (
          <div
            className={`rounded-xl border px-4 py-3 text-sm flex items-center justify-between gap-3 ${
              toast.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {toast.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{toast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-xs font-medium underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Mobile Slack bar */}
        <div className="sm:hidden flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs">
          {slack?.connected ? (
            <>
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                <Hash className="h-3.5 w-3.5" />
                Slack: {slack.teamName}
              </span>
              <button
                type="button"
                disabled={slackBusy}
                onClick={() => void handleDisconnectSlack()}
                className="text-rose-600 font-medium"
              >
                Disconnect
              </button>
            </>
          ) : (
            <>
              <span className="text-slate-600">Slack rate-limit alerts</span>
              <button
                type="button"
                disabled={slackBusy}
                onClick={() => void handleConnectSlack()}
                className="font-medium text-purple-600"
              >
                Connect Slack
              </button>
            </>
          )}
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Scheduled Queue</span>
              <Clock className="h-4 w-4 text-sky-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">
              {stats?.scheduled ?? '—'}
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Rate-Limit Rescheduled</span>
              <TimerReset className="h-4 w-4 text-amber-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">
              {stats?.rescheduled ?? '—'}
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Delivered (Ethereal)</span>
              <MailCheck className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">{stats?.sent ?? '—'}</div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Failed</span>
              <XCircle className="h-4 w-4 text-rose-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">{stats?.failed ?? '—'}</div>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex items-center justify-between border-b border-slate-200">
          <nav className="flex gap-6" aria-label="Email Tabs">
            <button
              type="button"
              onClick={() => handleTabChange('scheduled')}
              className={`pb-3 text-sm font-medium border-b-2 transition flex items-center gap-2 ${
                activeTab === 'scheduled'
                  ? 'border-emerald-600 text-emerald-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Clock className="h-4 w-4" />
              <span>Scheduled Emails</span>
              {stats && (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                  {stats.scheduled}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleTabChange('sent')}
              className={`pb-3 text-sm font-medium border-b-2 transition flex items-center gap-2 ${
                activeTab === 'sent'
                  ? 'border-emerald-600 text-emerald-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Send className="h-4 w-4" />
              <span>Sent Emails</span>
              {stats && (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                  {stats.sent + stats.failed}
                </span>
              )}
            </button>
          </nav>
        </div>

        {/* Main Table */}
        <EmailsTable
          mode={activeTab}
          data={emailsData}
          senders={senders}
          loading={tableLoading}
          error={tableError}
          search={search}
          statusFilter={statusFilter}
          senderFilter={senderFilter}
          page={page}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          onStatusFilterChange={(val) => {
            setStatusFilter(val);
            setPage(1);
          }}
          onSenderFilterChange={(val) => {
            setSenderFilter(val);
            setPage(1);
          }}
          onPageChange={setPage}
          onRefresh={() => {
            void loadEmails();
            void loadMetadata();
          }}
          onSelectEmail={(email) => setSelectedEmailId(email.id)}
        />
      </main>

      <ComposeModal
        open={composeOpen}
        senders={senders}
        defaultMinDelayMs={defaults.minDelayBetweenEmailsMs}
        defaultHourlyLimit={defaults.defaultHourlySenderLimit}
        onClose={() => setComposeOpen(false)}
        onOpenSenders={() => {
          setComposeOpen(false);
          setSendersOpen(true);
        }}
        onScheduled={(msg) => {
          setComposeOpen(false);
          setToast({ type: 'success', message: msg });
          setActiveTab('scheduled');
          setPage(1);
          void loadEmails();
          void loadMetadata();
        }}
      />

      <SendersModal
        open={sendersOpen}
        senders={senders}
        defaultHourlyLimit={defaults.defaultHourlySenderLimit}
        onClose={() => setSendersOpen(false)}
        onUpdated={() => void loadMetadata()}
      />

      <EmailDetailsModal emailId={selectedEmailId} onClose={() => setSelectedEmailId(null)} />
    </div>
  );
}

export default App;
