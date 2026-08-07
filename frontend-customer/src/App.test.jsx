import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import App from './App';

describe('App', () => {
  beforeEach(() => {
    sessionStorage.clear();
    window.history.pushState({}, '', '/');
  });

  it('renders the landing page when unauthenticated', async () => {
    render(<App />);
    expect(await screen.findByRole('button', { name: /browse projects/i })).toBeTruthy();
  });

  it('shows the customer journey pipeline on the landing page', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { name: /from first click to final delivery/i })).toBeTruthy();
    for (const step of ['Sign In', 'Select a Project', 'Place Your Order', 'Get It Delivered']) {
      expect(screen.getByRole('heading', { name: step })).toBeTruthy();
    }
  });

  it('opens the login form from the header', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /sign in/i }));
    expect(await screen.findByRole('heading', { name: /welcome to projectspark/i })).toBeTruthy();
  });

  it('navigates to Get in Touch from the header and updates the URL and title', async () => {
    render(<App />);
    fireEvent.click((await screen.findAllByRole('button', { name: /get in touch/i }))[0]);
    expect(await screen.findByRole('heading', { name: /get in touch/i })).toBeTruthy();
    expect(window.location.pathname).toBe('/get-in-touch');
    expect(document.title).toBe('Get in Touch — ProjectSpark');
  });

  it('serves Get in Touch on a direct /get-in-touch visit', async () => {
    window.history.pushState({}, '', '/get-in-touch');
    render(<App />);
    expect(await screen.findByRole('heading', { name: /get in touch/i })).toBeTruthy();
  });

  it('restores the landing page on browser back from Get in Touch', async () => {
    render(<App />);
    fireEvent.click((await screen.findAllByRole('button', { name: /get in touch/i }))[0]);
    expect(await screen.findByRole('heading', { name: /get in touch/i })).toBeTruthy();
    window.history.pushState({}, '', '/');
    fireEvent.popState(window);
    expect(await screen.findByRole('button', { name: /browse projects/i })).toBeTruthy();
  });
});
