import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CustomerDashboard from './CustomerDashboard';
import { apiGet, apiPost } from '../lib/api';

vi.mock('../lib/api', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  unwrapList: (d) => d?.data?.items || d?.data || []
}));

const verifiedRequest = {
  _id: 'r1',
  project_title: 'Portfolio Site',
  status: 'requested',
  payment_status: 'verified',
  agreed_price: 750,
  created_at: '2026-08-01T10:00:00Z',
  specs: { colors: 'blue', features: ['Auth'], custom_requirements: '' }
};

const startedRequest = {
  _id: 'r2',
  project_title: 'ML Pipeline',
  status: 'started',
  payment_status: 'verified',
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

const fillOrderForm = async () => {
  fireEvent.change(await screen.findByLabelText(/your name/i), { target: { value: 'Jane Customer' } });
  fireEvent.change(screen.getByLabelText(/project title/i), { target: { value: 'AI Student Management System' } });
  fireEvent.change(screen.getByLabelText(/additional notes/i), { target: { value: 'Need deployment assistance.' } });
};

describe('CustomerDashboard WhatsApp ordering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('VITE_WHATSAPP_NUMBER', '+91 98765-43210');
    vi.spyOn(window, 'open').mockImplementation(() => null);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('creates the request first, then opens WhatsApp with the encoded order message', async () => {
    mockApi([]);
    apiPost.mockResolvedValue({ id: 'req-1042', message: 'Project request submitted' });
    render(<CustomerDashboard customerEmail="jane@example.com" onAddNotification={vi.fn()} />);

    await fillOrderForm();
    fireEvent.click(screen.getByRole('button', { name: /place order & continue to whatsapp/i }));

    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(1));
    const [path, payload] = apiPost.mock.calls[0];
    expect(path).toBe('/requests');
    expect(payload.customer_email).toBe('jane@example.com');
    expect(payload.project_title).toBe('AI Student Management System');

    await waitFor(() => expect(window.open).toHaveBeenCalledTimes(1));
    const [url, target] = window.open.mock.calls[0];
    expect(target).toBe('_blank');
    expect(url.startsWith('https://wa.me/919876543210?text=')).toBe(true);
    const message = decodeURIComponent(url.split('?text=')[1]);
    expect(message).toContain('Order ID: req-1042');
    expect(message).toContain('AI Student Management System');
    expect(message).toContain('Name: Jane Customer');
    expect(message).toContain('Email: jane@example.com');
    expect(message).toContain('Need deployment assistance.');
    expect(message.toLowerCase()).not.toContain('token');

    // Fallback link is available if the popup was blocked.
    const fallback = await screen.findByRole('link', { name: /open whatsapp/i });
    expect(fallback.getAttribute('href')).toBe(url);
    expect(await screen.findByText(/request created successfully/i)).toBeTruthy();
    expect(screen.getByText('req-1042')).toBeTruthy();
  });

  it('does not open WhatsApp when the backend rejects the order', async () => {
    mockApi([]);
    apiPost.mockRejectedValue(new Error('server down'));
    const notify = vi.fn();
    render(<CustomerDashboard customerEmail="jane@example.com" onAddNotification={notify} />);

    await fillOrderForm();
    fireEvent.click(screen.getByRole('button', { name: /place order & continue to whatsapp/i }));

    await waitFor(() => expect(notify).toHaveBeenCalledWith('server down'));
    expect(window.open).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: /open whatsapp/i })).toBeNull();
  });

  it('prevents duplicate submissions while the order is in flight', async () => {
    mockApi([]);
    let resolvePost;
    apiPost.mockImplementation(() => new Promise((resolve) => { resolvePost = resolve; }));
    render(<CustomerDashboard customerEmail="jane@example.com" onAddNotification={vi.fn()} />);

    await fillOrderForm();
    const button = screen.getByRole('button', { name: /place order & continue to whatsapp/i });
    fireEvent.click(button);
    expect(await screen.findByRole('button', { name: /placing order/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /placing order/i }));
    expect(apiPost).toHaveBeenCalledTimes(1);

    resolvePost({ id: 'req-1', message: 'ok' });
    await waitFor(() => expect(window.open).toHaveBeenCalledTimes(1));
  });

  it('shows manual payment verification state without any payment/checkout UI', async () => {
    mockApi([verifiedRequest]);
    render(<CustomerDashboard customerEmail="jane@example.com" onAddNotification={vi.fn()} />);
    expect(await screen.findByText('Payment verified')).toBeTruthy();
    expect(screen.getByText(/agreed price/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /accept & pay/i })).toBeNull();
    expect(screen.queryByText(/qr code/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /negotiate/i })).toBeNull();
  });

  it('shows the delivery estimate and timeline for started projects', async () => {
    mockApi([startedRequest]);
    render(<CustomerDashboard customerEmail="jane@example.com" onAddNotification={vi.fn()} />);
    expect(await screen.findByText(/estimated delivery/i)).toBeTruthy();
    expect(screen.getByText('Building')).toBeTruthy();
  });

  it('filters project templates by the selected course', async () => {
    const courses = [
      { _id: 'c1', title: 'Machine Learning', description: 'ML projects', duration: '8 weeks', tags: [] },
      { _id: 'c2', title: 'Web Development', description: 'Web projects', duration: '8 weeks', tags: [] }
    ];
    const projects = [
      { _id: 'p1', title: 'Sales Forecast', category: 'Machine Learning', base_complexity: 'medium', course: 'Machine Learning' },
      { _id: 'p2', title: 'Portfolio Site', category: 'Web Development', base_complexity: 'low', course: 'Web Development' }
    ];
    apiGet.mockImplementation((path) => {
      if (path === '/courses') return Promise.resolve({ data: courses });
      if (path === '/projects') return Promise.resolve({ data: projects });
      if (path === '/requests') return Promise.resolve({ data: [] });
      return Promise.resolve({ data: [] });
    });
    render(<CustomerDashboard customerEmail="jane@example.com" onAddNotification={vi.fn()} />);

    // No course selected yet → the project dropdown is not offered.
    expect(screen.queryByRole('combobox', { name: /choose a project/i })).toBeNull();

    // Pick the Machine Learning course.
    fireEvent.click(await screen.findByRole('button', { name: /machine learning/i }));

    const dropdown = screen.getByRole('combobox', { name: /choose a project/i });
    expect(dropdown).toBeTruthy();
    expect(dropdown.querySelectorAll('option').length).toBe(2); // placeholder + 1 project
    expect(screen.getByText('Sales Forecast')).toBeTruthy();
    expect(screen.queryByText('Portfolio Site')).toBeNull();

    // Selecting the project fills the order form.
    fireEvent.change(dropdown, { target: { value: 'p1' } });
    expect(screen.getByLabelText(/project title/i).value).toBe('Sales Forecast');
  });
});
