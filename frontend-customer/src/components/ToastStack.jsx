import React from 'react';
import { Info } from 'lucide-react';

/**
 * Fixed-position toast renderer. `role="status"` + `aria-live="polite"`
 * so screen readers announce notifications as they appear.
 */
export default function ToastStack({ toasts }) {
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} className="toast">
          <Info size={16} color="var(--accent)" aria-hidden="true" />
          {t.message}
        </div>
      ))}
    </div>
  );
}
