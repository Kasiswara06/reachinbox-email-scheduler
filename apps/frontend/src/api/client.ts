import type {
  CampaignDTO,
  CsvParseResult,
  PaginatedResponse,
  ScheduleEmailsInput,
  ScheduledEmailDTO,
  SenderDTO,
  SlackIntegrationDTO,
  UserDTO,
} from '@reachinbox/shared';

export const API_BASE_URL =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, status: number, code = 'API_ERROR', details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${API_BASE_URL}${path}`;
  const isFormData = init?.body instanceof FormData;

  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let payload: { error?: { message?: string; code?: string; details?: unknown } } | null = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
    throw new ApiError(
      payload?.error?.message ?? `Request failed (${res.status})`,
      res.status,
      payload?.error?.code ?? 'HTTP_ERROR',
      payload?.error?.details,
    );
  }

  return (await res.json()) as T;
}

export interface AuthMeResponse {
  user: UserDTO;
  defaults: {
    minDelayBetweenEmailsMs: number;
    defaultHourlySenderLimit: number;
    workerConcurrency: number;
  };
}

export interface EmailStatsResponse {
  scheduled: number;
  rescheduled: number;
  sent: number;
  failed: number;
  cancelled: number;
}

export const api = {
  getGoogleLoginUrl: () => `${API_BASE_URL}/api/auth/google`,
  getBullBoardUrl: () => `${API_BASE_URL}/admin/queues`,

  getMe: () => request<AuthMeResponse>('/api/auth/me'),
  logout: () => request<{ success: boolean }>('/api/auth/logout', { method: 'POST' }),

  getSenders: () => request<{ senders: SenderDTO[] }>('/api/senders'),
  createSender: (data: {
    name: string;
    email: string;
    smtpHost?: string;
    smtpPort?: number;
    smtpUser?: string;
    smtpPass?: string;
    hourlyLimit?: number;
    isDefault?: boolean;
  }) =>
    request<{ sender: SenderDTO }>('/api/senders', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  deleteSender: (id: string) =>
    request<{ success: boolean }>(`/api/senders/${id}`, { method: 'DELETE' }),

  parseUpload: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<CsvParseResult>('/api/uploads/parse', {
      method: 'POST',
      body: form,
    });
  },

  scheduleEmails: (payload: ScheduleEmailsInput) =>
    request<{ campaign: CampaignDTO; deduplicated: boolean }>('/api/emails/schedule', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getEmails: (params: {
    tab: 'scheduled' | 'sent' | 'failed' | 'all';
    status?: string;
    senderId?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    qs.set('tab', params.tab);
    if (params.status) qs.set('status', params.status);
    if (params.senderId) qs.set('senderId', params.senderId);
    if (params.search) qs.set('search', params.search);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    return request<PaginatedResponse<ScheduledEmailDTO>>(`/api/emails?${qs.toString()}`);
  },

  getEmailStats: () => request<EmailStatsResponse>('/api/emails/stats'),
  getEmailById: (id: string) => request<{ email: ScheduledEmailDTO }>(`/api/emails/${id}`),

  getSlackStatus: () => request<SlackIntegrationDTO>('/api/slack/status'),
  getSlackConnectUrl: () => request<{ url: string }>('/api/slack/connect'),
  disconnectSlack: () =>
    request<{ success: boolean; connected: boolean }>('/api/slack/disconnect', {
      method: 'POST',
    }),
};
