import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { usePolling } from '../hooks/usePolling';

const POLL_INTERVAL_MS = 5000;

/**
 * Header notification bell + dropdown with self-contained polling.
 * Polling pauses on hidden tabs and only runs while `enabled`.
 */
export default function NotificationCenter({ endpoint, enabled, title, emptyText }) {
  const [notifications, setNotifications] = useState([]);
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const data = await apiGet(endpoint);
      setNotifications(data?.data?.items || []);
    } catch (err) {
      console.error('Error loading notifications:', err);
    }
  }, [endpoint]);

  useEffect(() => {
    if (enabled) {
      load();
    } else {
      setNotifications([]);
    }
  }, [enabled, load]);

  usePolling(load, POLL_INTERVAL_MS, { enabled });

  useEffect(() => {
    if (!open) return undefined;
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleEscape = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  const handleMarkRead = async (id) => {
    try {
      await apiPost(`/notifications/${id}/read`, {});
      setNotifications(prev => prev.map(n => (n._id === id ? { ...n, read: true } : n)));
    } catch (err) {
      console.error(err);
    }
  };

  const unreadCount = notifications.filter(n => !n.read).length;

  return (
    <div style={{ position: 'relative' }} ref={containerRef}>
      <button
        type="button"
        className="notification-bell"
        onClick={() => setOpen(o => !o)}
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="true"
      >
        <Bell size={20} aria-hidden="true" />
        {unreadCount > 0 && <span className="bell-badge" aria-hidden="true" />}
      </button>
      {open && (
        <div className="notification-dropdown" role="menu" aria-label={title}>
          <h4 style={{ fontSize: '0.9rem', marginBottom: '0.5rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.4rem' }}>
            {title}
          </h4>
          {notifications.length === 0 ? (
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>{emptyText}</p>
          ) : (
            notifications.map(n => (
              <button type="button" key={n._id} onClick={() => handleMarkRead(n._id)} className={`notification-item ${!n.read ? 'unread' : ''}`}>
                <div style={{ fontWeight: 600 }}>{n.title}</div>
                <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{n.message}</p>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
