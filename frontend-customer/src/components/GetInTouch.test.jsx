import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import GetInTouch from './GetInTouch';

describe('GetInTouch', () => {
  it('renders the hero and all contact topics', () => {
    render(<GetInTouch />);
    expect(screen.getByRole('heading', { name: /get in touch/i })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /project requirements/i })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /custom requests/i })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /collaboration/i })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /questions & support/i })).toBeTruthy();
  });

  it('renders a LinkedIn card for each team member with safe link attributes', () => {
    render(<GetInTouch />);
    const expectedProfiles = {
      'Rushmanth Nalluri': 'https://www.linkedin.com/in/rushmanthnalluri/',
      'Sai Nikhil Vukka': 'https://www.linkedin.com/in/sai-nikhil-vukka-iitm/'
    };
    for (const [name, url] of Object.entries(expectedProfiles)) {
      expect(screen.getByRole('heading', { name })).toBeTruthy();
      const link = screen.getByRole('link', { name: new RegExp(`connect with ${name} on linkedin`, 'i') });
      expect(link.getAttribute('href')).toBe(url);
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toContain('noopener');
      expect(link.getAttribute('rel')).toContain('noreferrer');
    }
  });

  it('calls onExplore from the closing call to action', () => {
    const onExplore = vi.fn();
    render(<GetInTouch onExplore={onExplore} />);
    fireEvent.click(screen.getByRole('button', { name: /explore the portal/i }));
    expect(onExplore).toHaveBeenCalledTimes(1);
  });
});
