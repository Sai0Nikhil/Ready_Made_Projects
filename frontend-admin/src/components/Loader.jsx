import React from 'react';

/**
 * Consistent loading indicator. Use `fullScreen` for app-boot states,
 * otherwise renders an in-section placeholder.
 */
export default function Loader({ message = 'Loading…', fullScreen = false }) {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '1rem',
        textAlign: 'center',
        ...(fullScreen ? { minHeight: '100vh' } : { padding: '3rem' })
      }}
    >
      <div className="spinner" aria-hidden="true" />
      <span style={{ fontStyle: 'italic', color: 'var(--text-secondary)' }}>{message}</span>
    </div>
  );
}
