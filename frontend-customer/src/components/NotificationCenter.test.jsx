import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import NotificationCenter from './NotificationCenter';
import { apiGet, apiPost } from '../lib/api';

vi.mock('../lib/api', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn().mockResolvedValue({})
}));

describe('NotificationCenter', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiPost.mockClear();
  });

  it('shows the empty state when there are no notifications', async () => {
    apiGet.mockResolvedValue({ data: { items: [] } });
    render(<NotificationCenter endpoint="/notifications?recipient=a@b.c" enabled title="In-App Notifications" emptyText="No notifications." />);
    fireEvent.click(screen.getByRole('button', { name: /notifications/i }));
    expect(await screen.findByText('No notifications.')).toBeTruthy();
  });

  it('renders notifications and marks them read on click', async () => {
    apiGet.mockResolvedValue({
      data: { items: [{ _id: '1', title: 'Price offer', message: 'An estimate is ready', read: false }] }
    });
    render(<NotificationCenter endpoint="/x" enabled title="Alerts" emptyText="None" />);
    fireEvent.click(screen.getByRole('button', { name: /notifications/i }));
    expect(await screen.findByText('Price offer')).toBeTruthy();
    fireEvent.click(screen.getByText('Price offer'));
    expect(apiPost).toHaveBeenCalledWith('/notifications/1/read', {});
  });

  it('does not fetch while disabled', () => {
    render(<NotificationCenter endpoint="/x" enabled={false} title="Alerts" emptyText="None" />);
    expect(apiGet).not.toHaveBeenCalled();
  });
});
