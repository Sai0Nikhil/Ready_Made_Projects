import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import App from './App';

describe('App', () => {
  beforeEach(() => sessionStorage.clear());

  it('renders the landing page when unauthenticated', async () => {
    render(<App />);
    expect(await screen.findByRole('button', { name: /explore student portal/i })).toBeTruthy();
  });

  it('opens the login form from the header', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /sign in/i }));
    expect(await screen.findByRole('heading', { name: /access portal/i })).toBeTruthy();
  });
});
