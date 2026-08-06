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
    render(<NotificationCenter endpoint="/notifications?recipient=admin" enabled title="System Alerts & Logs" emptyText="No system alerts." />);
    fireEvent.click(screen.getByRole('button', { name: /notifications/i }));
    expect(await screen.findByText('No system alerts.')).toBeTruthy();
  });

  it('renders notifications and marks them read on click', async () => {
    apiGet.mockResolvedValue({
      data: { items: [{ _id: '1', title: 'New request', message: 'A client submitted specs', read: false }] }
    });
    render(<NotificationCenter endpoint="/x" enabled title="Alerts" emptyText="None" />);
    fireEvent.click(screen.getByRole('button', { name: /notifications/i }));
    expect(await screen.findByText('New request')).toBeTruthy();
    fireEvent.click(screen.getByText('New request'));
    expect(apiPost).toHaveBeenCalledWith('/notifications/1/read', {});
  });

  it('does not fetch while disabled', () => {
    render(<NotificationCenter endpoint="/x" enabled={false} title="Alerts" emptyText="None" />);
    expect(apiGet).not.toHaveBeenCalled();
  });
});
