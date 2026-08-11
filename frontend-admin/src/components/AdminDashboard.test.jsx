import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AdminDashboard from './AdminDashboard';
import { apiGet, apiPost, apiPostForm, apiDelete } from '../lib/api';

vi.mock('../lib/api', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn().mockResolvedValue({ message: 'ok' }),
  apiPostForm: vi.fn().mockResolvedValue({ message: 'ok', data: { imported: 2, skipped: 1 } }),
  apiDelete: vi.fn().mockResolvedValue({}),
  unwrapList: (d) => d?.data?.items || d?.data || []
}));

const baseRequest = {
  _id: 'r1',
  project_title: 'ML Dashboard',
  customer_name: 'John Doe',
  customer_email: 'john@example.com',
  status: 'requested',
  payment_status: 'unverified',
  ml_estimated_price: 500,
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
    expect(screen.getByText('not verified')).toBeTruthy();
  });

  it('verifies a payment manually, recording the agreed price', async () => {
    mockApi();
    render(<AdminDashboard onAddNotification={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /verify payment/i }));
    fireEvent.change(screen.getByLabelText(/agreed price/i), { target: { value: '750' } });
    fireEvent.click(screen.getByRole('button', { name: /confirm payment verified/i }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/requests/r1/verify-payment', { price: 750 }));
  });

  it('allows verifying a payment without a price', async () => {
    mockApi();
    render(<AdminDashboard onAddNotification={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /verify payment/i }));
    fireEvent.click(screen.getByRole('button', { name: /confirm payment verified/i }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/requests/r1/verify-payment', {}));
  });

  it('offers Start Project only after payment is verified', async () => {
    mockApi([{ ...baseRequest, payment_status: 'verified', agreed_price: 750 }]);
    render(<AdminDashboard onAddNotification={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /start project/i }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/requests/r1/start', {}));
  });

  it('requires confirmation before deleting a course', async () => {
    mockApi([], [{ _id: 'c1', title: 'Deep Learning', duration: '8 weeks' }]);
    render(<AdminDashboard onAddNotification={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /delete deep learning/i }));
    expect(await screen.findByRole('alertdialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    await waitFor(() => expect(apiDelete).toHaveBeenCalledWith('/courses/c1'));
  });

  it('uploads a project list from an Excel/CSV file', async () => {
    mockApi();
    const notify = vi.fn();
    render(<AdminDashboard onAddNotification={notify} />);
    const file = new File(['Course,Title,Description\nML,Sales Forecast,description'], 'projects.csv', { type: 'text/csv' });
    fireEvent.change(screen.getByLabelText(/projects excel/i), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: /upload projects list/i }));
    await waitFor(() => expect(apiPostForm).toHaveBeenCalledWith('/projects/upload', expect.any(FormData)));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining('2 project(s) uploaded')));
  });

  it('requires confirmation before deleting a customer request', async () => {
    mockApi();
    render(<AdminDashboard onAddNotification={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /delete request ML Dashboard/i }));
    expect(await screen.findByRole('alertdialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    await waitFor(() => expect(apiDelete).toHaveBeenCalledWith('/requests/r1'));
  });
});
