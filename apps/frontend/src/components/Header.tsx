import type { SlackIntegrationDTO, UserDTO } from '@reachinbox/shared';
import {
  Activity,
  Hash,
  LogOut,
  MailCheck,
  Plus,
  Settings2,
  Unplug,
} from 'lucide-react';
import { api } from '../api/client';

interface HeaderProps {
  user: UserDTO;
  slack: SlackIntegrationDTO | null;
  onCompose: () => void;
  onManageSenders: () => void;
  onConnectSlack: () => void;
  onDisconnectSlack: () => void;
  onLogout: () => void;
  slackBusy: boolean;
}

export function Header({
  user,
  slack,
  onCompose,
  onManageSenders,
  onConnectSlack,
  onDisconnectSlack,
  onLogout,
  slackBusy,
}: HeaderProps) {
  const initials = user.name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-emerald-600 flex items-center justify-center text-white shadow-sm">
            <MailCheck className="h-5 w-5" />
          </div>
          <div>
            <span className="font-bold text-slate-900 tracking-tight">ReachInbox</span>
            <span className="hidden sm:inline-block ml-2 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 border border-emerald-200">
              Email Scheduler
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={onCompose}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-3.5 py-2 shadow-sm transition"
          >
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">Compose New Email</span>
            <span className="sm:hidden">Compose</span>
          </button>

          <button
            type="button"
            onClick={onManageSenders}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium px-3 py-2 transition"
            title="Manage Senders"
          >
            <Settings2 className="h-4 w-4" />
            <span className="hidden md:inline">Senders</span>
          </button>

          {slack?.connected ? (
            <div className="hidden lg:flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800">
              <Hash className="h-3.5 w-3.5 text-emerald-600" />
              <span className="font-medium max-w-[120px] truncate">{slack.teamName}</span>
              <button
                type="button"
                disabled={slackBusy}
                onClick={onDisconnectSlack}
                className="ml-1 text-emerald-700 hover:text-rose-700 underline disabled:opacity-50"
                title="Disconnect Slack"
              >
                Disconnect
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={slackBusy}
              onClick={onConnectSlack}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium px-3 py-2 transition disabled:opacity-50"
            >
              <Unplug className="h-4 w-4 text-purple-600" />
              <span>{slackBusy ? 'Connecting...' : 'Connect Slack'}</span>
            </button>
          )}

          <a
            href={api.getBullBoardUrl()}
            target="_blank"
            rel="noreferrer"
            className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium px-3 py-2 transition"
            title="Open Bull Board Queue Monitor"
          >
            <Activity className="h-4 w-4 text-sky-600" />
            <span>Bull Board</span>
          </a>

          <div className="h-6 w-px bg-slate-200 hidden sm:block" />

          <div className="flex items-center gap-2.5">
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.name}
                className="h-8 w-8 rounded-full border border-slate-200 object-cover"
              />
            ) : (
              <div className="h-8 w-8 rounded-full bg-slate-800 text-white text-xs font-semibold flex items-center justify-center">
                {initials}
              </div>
            )}
            <div className="hidden lg:block text-left leading-tight">
              <div className="text-sm font-medium text-slate-900 max-w-[150px] truncate">
                {user.name}
              </div>
              <div className="text-xs text-slate-500 max-w-[150px] truncate">{user.email}</div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center justify-center rounded-lg p-2 text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
