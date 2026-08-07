import { describe, it, expect, afterEach, vi } from 'vitest';
import { buildWhatsAppOrderMessage, buildWhatsAppUrl, getWhatsAppNumber } from './whatsapp';

const baseOrder = {
  orderId: 'abc123req',
  projectTitle: 'AI Student Management System',
  customerName: 'Rushmanth Nalluri',
  customerEmail: 'rushmanth21@gmail.com',
  specs: {
    features: ['Java backend', 'React frontend', 'MongoDB'],
    custom_requirements: 'Need deployment assistance.'
  }
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('getWhatsAppNumber', () => {
  it('normalizes the configured number to digits only', () => {
    vi.stubEnv('VITE_WHATSAPP_NUMBER', '+91 98765-43210');
    expect(getWhatsAppNumber()).toBe('919876543210');
  });

  it('returns an empty string when not configured', () => {
    vi.stubEnv('VITE_WHATSAPP_NUMBER', '');
    expect(getWhatsAppNumber()).toBe('');
  });
});

describe('buildWhatsAppOrderMessage', () => {
  it('includes the real order id, project, requirements, and customer', () => {
    const message = buildWhatsAppOrderMessage(baseOrder);
    expect(message).toContain('Order ID: abc123req');
    expect(message).toContain('AI Student Management System');
    expect(message).toContain('- Java backend');
    expect(message).toContain('- React frontend');
    expect(message).toContain('- MongoDB');
    expect(message).toContain('Need deployment assistance.');
    expect(message).toContain('Name: Rushmanth Nalluri');
    expect(message).toContain('Email: rushmanth21@gmail.com');
    expect(message).toContain('final price, payment details, and delivery timeline');
  });

  it('omits optional sections when there is no data for them', () => {
    const message = buildWhatsAppOrderMessage({ ...baseOrder, specs: { features: [], custom_requirements: '' } });
    expect(message).not.toContain('Requirements:');
    expect(message).not.toContain('Additional Requirements:');
    expect(message).toContain('Order ID: abc123req');
  });

  it('never contains credentials or tokens', () => {
    const message = buildWhatsAppOrderMessage(baseOrder).toLowerCase();
    for (const forbidden of ['password', 'jwt', 'bearer', 'access_token', 'refresh_token', 'secret', 'mongodb://']) {
      expect(message).not.toContain(forbidden);
    }
  });
});

describe('buildWhatsAppUrl', () => {
  it('builds a wa.me click-to-chat URL with an encoded message', () => {
    vi.stubEnv('VITE_WHATSAPP_NUMBER', '919876543210');
    const url = buildWhatsAppUrl(buildWhatsAppOrderMessage(baseOrder));
    expect(url.startsWith('https://wa.me/919876543210?text=')).toBe(true);
    const encoded = url.split('?text=')[1];
    expect(encoded).not.toContain('\n');
    expect(decodeURIComponent(encoded)).toContain('Order ID: abc123req');
  });

  it('returns null when no number is configured', () => {
    vi.stubEnv('VITE_WHATSAPP_NUMBER', '');
    expect(buildWhatsAppUrl('hello')).toBeNull();
  });
});
