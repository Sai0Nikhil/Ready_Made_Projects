import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CustomerDashboard from './CustomerDashboard';
import { apiGet, apiPost } from '../lib/api';

vi.mock('../lib/api', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn().mockResolvedValue({ message: 'ok' }),
  unwrapList: (d) => d?.data?.items || d?.data || []
}));

const offeredRequest = {
  _id: 'r1',
  project_title: 'Portfolio Site',
  status: 'offered',
  admin_final_price: 750,
  created_at: '2026-08-01T10:00:00Z',
  specs: { colors: 'blue', features: ['Auth'], custom_requirements: '' }
};

const startedRequest = {
  _id: 'r2',
  project_title: 'ML Pipeline',
  status: 'started',
  admin_final_price: 900,
  created_at: '2026-08-01T10:00:00Z',
  delivery_due_at: '2026-08-10T10:00:00Z',
  specs: { colors: 'light', features: [] }
};

const mockApi = (requests) => {
  apiGet.mockImplementation((path) => {
    if (path === '/requests') return Promise.resolve({ data: requests });
    return Promise.resolve({ data: [] });
  });
};

describe('CustomerDashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lets the customer accept a price offer', async () => {
    mockApi([offeredRequest]);
    render(<CustomerDashboard customerEmail="c@example.com" onAddNotification={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /accept & pay/i }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/requests/r1/respond', { action: 'accept' }));
  });

  it('shows the delivery estimate and timeline for started projects', async () => {
    mockApi([startedRequest]);
    render(<CustomerDashboard customerEmail="c@example.com" onAddNotification={vi.fn()} />);
    expect(await screen.findByText(/estimated delivery/i)).toBeTruthy();
    expect(screen.getByText('Building')).toBeTruthy();
  });
});
