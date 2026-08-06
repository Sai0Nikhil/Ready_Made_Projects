import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AdminDashboard from './AdminDashboard';
import { apiGet, apiPost, apiDelete } from '../lib/api';

vi.mock('../lib/api', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn().mockResolvedValue({ message: 'ok' }),
  apiDelete: vi.fn().mockResolvedValue({}),
  unwrapList: (d) => d?.data?.items || d?.data || []
}));

const baseRequest = {
  _id: 'r1',
  project_title: 'ML Dashboard',
  customer_name: 'John Doe',
  customer_email: 'john@example.com',
  status: 'requested',
  ml_estimated_price: 500,
  admin_final_price: 0,
  specs: { colors: 'dark', color_type: 'standard', urgency: 'standard', num_pages: 5, features: ['Auth'] }
};

const mockApi = (requests = [baseRequest], courses = []) => {
  apiGet.mockImplementation((path) => {
    if (path === '/courses') return Promise.resolve({ data: courses });
    if (path === '/projects') return Promise.resolve({ data: [] });
    if (path === '/requests') return Promise.resolve({ data: requests });
    return Promise.resolve({ data: [] });
  });
};

describe('AdminDashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders customer requests after loading', async () => {
    mockApi();
    render(<AdminDashboard onAddNotification={vi.fn()} />);
    expect(await screen.findByText('ML Dashboard')).toBeTruthy();
    expect(screen.getByText('requested')).toBeTruthy();
  });

  it('validates the price before sending an estimate', async () => {
    mockApi();
    const notify = vi.fn();
    render(<AdminDashboard onAddNotification={notify} />);
    fireEvent.click(await screen.findByRole('button', { name: /send offer/i }));
    fireEvent.change(screen.getByLabelText(/final propose price/i), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /submit price/i }));
    expect(notify).toHaveBeenCalledWith('Please enter a valid price.');
    expect(apiPost).not.toHaveBeenCalled();
  });

  it('requires confirmation before deleting a course', async () => {
    mockApi([], [{ _id: 'c1', title: 'Deep Learning', duration: '8 weeks' }]);
    render(<AdminDashboard onAddNotification={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /delete deep learning/i }));
    expect(await screen.findByRole('alertdialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    await waitFor(() => expect(apiDelete).toHaveBeenCalledWith('/courses/c1'));
  });
});
