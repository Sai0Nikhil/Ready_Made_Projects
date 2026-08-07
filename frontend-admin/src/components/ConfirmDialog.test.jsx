import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ConfirmDialog from './ConfirmDialog';

describe('ConfirmDialog', () => {
  it('renders nothing when closed', () => {
    const { container } = render(<ConfirmDialog open={false} title="Delete?" onConfirm={() => {}} onCancel={() => {}} />);
    expect(container.firstChild).toBeNull();
  });

  it('invokes onConfirm and onCancel', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmDialog open title="Delete this course?" message="This cannot be undone." onConfirm={onConfirm} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole('button', { name: /confirm/i }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('cancels on overlay click', () => {
    const onCancel = vi.fn();
    const { container } = render(<ConfirmDialog open title="Delete?" onConfirm={() => {}} onCancel={onCancel} />);
    fireEvent.click(container.querySelector('.dialog-overlay'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('moves focus to the confirm button when opened', () => {
    render(<ConfirmDialog open title="Delete?" onConfirm={() => {}} onCancel={() => {}} />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /confirm/i }));
  });
});
