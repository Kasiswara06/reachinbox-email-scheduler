import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ComposeModal } from './ComposeModal';

describe('ComposeModal', () => {
  it('parses pasted emails and displays recipient preview count', () => {
    render(
      <ComposeModal
        open={true}
        senders={[
          {
            id: '11111111-1111-1111-1111-111111111111',
            name: 'Default Sender',
            email: 'sender@ethereal.email',
            smtpHost: 'smtp.ethereal.email',
            smtpPort: 587,
            hourlyLimit: 50,
            isDefault: true,
            isActive: true,
            createdAt: new Date().toISOString(),
          },
        ]}
        defaultMinDelayMs={2000}
        defaultHourlyLimit={50}
        onClose={vi.fn()}
        onScheduled={vi.fn()}
        onOpenSenders={vi.fn()}
      />,
    );

    const textarea = screen.getByPlaceholderText(/Or paste emails/i);
    fireEvent.change(textarea, {
      target: { value: 'lead1@example.com, lead2@example.com, lead1@example.com, bad-email' },
    });
    fireEvent.click(screen.getByText('Parse Pasted Emails'));

    expect(screen.getByText('2 valid recipients')).toBeInTheDocument();
    expect(screen.getByText('Duplicates removed: 1')).toBeInTheDocument();
    expect(screen.getByText('Invalid rejected: 1')).toBeInTheDocument();
  });
});
