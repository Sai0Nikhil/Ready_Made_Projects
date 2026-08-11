import React, { lazy, Suspense, useState, useEffect, useCallback, useRef } from 'react';
import {
  LogOut,
  ShieldCheck,
  TrendingUp,
  Server,
  Zap,
  ArrowRight
} from 'lucide-react';
import { apiGet, apiPost, unwrapItem, clearTokens, storeAuthTokens } from './lib/api';
import { useToasts } from './hooks/useToasts';
import ToastStack from './components/ToastStack';
import Loader from './components/Loader';
import NotificationCenter from './components/NotificationCenter';
import ErrorBoundary from './components/ErrorBoundary';

const AdminDashboard = lazy(() => import('./components/AdminDashboard'));

export default function App() {
  const [currentPage, setCurrentPage] = useState('landing');
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleConnecting, setIsGoogleConnecting] = useState(false);

  const { toasts, addToast } = useToasts();

  const handleLogout = useCallback(async () => {
    try {
      await apiPost('/auth/logout', {}, { public: false });
    } catch (err) {
      console.error(err);
    } finally {
      clearTokens();
      setUser(null);
      setCurrentPage('landing');
      addToast('Admin session terminated.');
    }
  }, [addToast]);

  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;

  const fetchSession = useCallback(async () => {
    try {
      const data = await apiGet('/auth/session');
      const currentUser = unwrapItem(data);
      if (!currentUser || currentUser.role !== 'admin') {
        void handleLogout();
        addToast('Access denied. Admin privileges required.');
        return;
      }
      setUser(currentUser);
      if (currentPageRef.current === 'landing' || currentPageRef.current === 'login') {
        setCurrentPage('dashboard');
      }
    } catch (err) {
      console.error(err);
      void handleLogout();
    } finally {
      setAuthLoading(false);
    }
  }, [handleLogout, addToast]);

  useEffect(() => {
    const storedToken = sessionStorage.getItem('admin_token');
    if (storedToken) {
      fetchSession();
    } else {
      setAuthLoading(false);
    }
  }, [fetchSession]);

  // Wake the sleeping (free-tier) API as soon as the page loads, so the
  // Google sign-in redirect is not stuck behind a full cold start.
  useEffect(() => {
    apiGet('/health', { public: true }).catch(() => {});
  }, []);

  useEffect(() => {
    const queryParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const callbackToken = hashParams.get('token') || hashParams.get('access_token') || queryParams.get('token') || queryParams.get('access_token');
    if (callbackToken) {
      storeAuthTokens({
        access_token: callbackToken,
        refresh_token: hashParams.get('refresh_token') || queryParams.get('refresh_token') || undefined,
      });
      window.history.replaceState({}, document.title, window.location.pathname);
      addToast('Authenticated securely via Google OAuth');
      fetchSession();
    }
  }, [addToast, fetchSession]);

  const handleEmailLogin = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const data = await apiPost('/auth/login', {
        email: loginEmail,
        password: loginPassword
      });
      if (data.role !== 'admin') {
        addToast('Access Denied. You do not have admin privileges.');
        return;
      }
      storeAuthTokens(data);
      setUser(data);
      addToast(`Welcome to the command center, ${data.name}`);
      setCurrentPage('dashboard');
    } catch (err) {
      console.error(err);
      addToast(err.message || 'Authentication failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (isGoogleConnecting) return;
    setIsGoogleConnecting(true);
    // The free-tier API sleeps when idle; if the redirect takes a while,
    // explain why instead of looking unresponsive.
    const slowWakeNotice = setTimeout(() => {
      addToast('Waking up the server — the first sign-in can take up to a minute.');
    }, 5000);
    try {
      const data = await apiGet('/auth/oauth/login?portal=admin', { public: true });
      if (data.data?.use_mock) {
        addToast(data.data.message);
        setIsGoogleConnecting(false);
      } else {
        window.location.href = data.data?.url || data.url;
      }
    } catch (err) {
      console.error(err);
      addToast('Could not reach the server. Please try again in a moment.');
      setIsGoogleConnecting(false);
    } finally {
      clearTimeout(slowWakeNotice);
    }
  };

  const isAuthenticated = Boolean(sessionStorage.getItem('admin_token') && user);

  if (authLoading) {
    return <Loader fullScreen message="Initializing Admin Security Context..." />;
  }

  return (
    <div className="app-container">
      <header>
        <button type="button" className="logo" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }} onClick={() => setCurrentPage(sessionStorage.getItem('admin_token') ? 'dashboard' : 'landing')}>
          <ShieldCheck size={24} color="var(--accent)" />
          <span>ProjectSpark</span> Admin
        </button>

        <div className="flex-row-gap">
          {isAuthenticated ? (
            <>
              <NotificationCenter
                endpoint="/notifications?recipient=admin"
                enabled={isAuthenticated}
                title="System Alerts & Logs"
                emptyText="No system alerts."
              />

              <div className="flex-row-gap" style={{ borderLeft: '1px solid var(--border)', paddingLeft: '1rem' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)' }}>SuperAdmin</span>
                <button className="notification-bell" style={{ color: 'var(--error-dark)' }} onClick={handleLogout} aria-label="Logout">
                  <LogOut size={18} />
                </button>
              </div>
            </>
          ) : (
            <>
              <button className="tab-btn" onClick={() => setCurrentPage('landing')}>Overview</button>
              <button className="btn btn-primary" onClick={() => setCurrentPage('login')}>Admin Login</button>
            </>
          )}
        </div>
      </header>

      <main>
        {currentPage === 'landing' && (
          <div className="spacing-y-lg animate-fade-in-up" style={{ textAlign: 'center', padding: '3rem 0' }}>
            <span style={{ color: 'var(--accent)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', fontSize: '0.9rem' }}>
              Central Command
            </span>
            <h1 style={{ fontSize: '3.6rem', fontWeight: 800, lineHeight: 1.1, color: 'var(--text-primary)', maxWidth: '800px', margin: '0.5rem auto 1.5rem auto' }}>
              Manage operations, prices, and <span>development cycles.</span>
            </h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '1.2rem', maxWidth: '600px', margin: '0 auto 2rem auto' }}>
              This portal is restricted to authorized engineers and business administrators. Oversee incoming RFPs and coordinate source code delivery.
            </p>
            <button className="btn btn-primary" style={{ padding: '1rem 2.2rem', fontSize: '1.05rem' }} onClick={() => setCurrentPage(sessionStorage.getItem('admin_token') ? 'dashboard' : 'login')}>
              Enter Command Center <ArrowRight size={18} />
            </button>

            <div className="features-grid">
              <div className="card">
                <TrendingUp size={32} color="var(--accent)" style={{ marginBottom: '1rem' }} />
                <h3 className="card-title">Dynamic Quoting</h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>Review ML-generated price predictions, negotiate final rates with clients on WhatsApp, and verify payments manually.</p>
              </div>
              <div className="card">
                <Server size={32} color="var(--accent)" style={{ marginBottom: '1rem' }} />
                <h3 className="card-title">Curriculum Management</h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>Push updates to available standard courses and uploaded project templates directly to the customer database.</p>
              </div>
              <div className="card">
                <Zap size={32} color="var(--accent)" style={{ marginBottom: '1rem' }} />
                <h3 className="card-title">Automated Workflows</h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>One-click transitions from 'Approved' to 'Development', triggering automated client SMTP notifications.</p>
              </div>
            </div>
          </div>
        )}

        {currentPage === 'login' && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '3rem 0' }} className="animate-fade-in-up">
            <div className="card" style={{ width: '100%', maxWidth: '440px' }}>
              <h2 className="card-title" style={{ textAlign: 'center', fontSize: '1.8rem', marginBottom: '0.5rem' }}>Admin Access</h2>
              <p className="card-subtitle" style={{ textAlign: 'center' }}>Secure authorization required.</p>

              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={isGoogleConnecting}
                aria-busy={isGoogleConnecting}
                className="btn btn-secondary"
                style={{ width: '100%', display: 'flex', gap: '0.75rem', justifyContent: 'center', margin: '1rem 0 1.5rem 0', padding: '0.85rem' }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M23.7 12.3c0-.8-.1-1.7-.2-2.5H12v4.8h6.6c-.3 1.5-1.1 2.8-2.4 3.7v3.1h3.9c2.3-2.1 3.6-5.2 3.6-9.1z"/>
                  <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3.1c-1.1.7-2.5 1.2-4.1 1.2-3.2 0-5.8-2.1-6.8-5H1.2v3.2C3.2 21.4 7.3 24 12 24z"/>
                  <path fill="#FBBC05" d="M5.2 14.2c-.3-.8-.4-1.8-.4-2.7s.1-1.9.4-2.7V5.6H1.2C.4 7.2 0 9.1 0 11.2s.4 4 1.2 5.6l4-3.2z"/>
                  <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C17.9 1.2 15.2 0 12 0 7.3 0 3.2 2.6 1.2 6.6l4 3.2c1-2.9 3.6-5 6.8-5z"/>
                </svg>
                {isGoogleConnecting ? 'Connecting to Google…' : 'Authorize via Google Workspace'}
              </button>

              <form onSubmit={handleEmailLogin} className="spacing-y-md">
                <div className="form-group">
                  <label htmlFor="admin-email">Admin ID (Email)</label>
                  <input id="admin-email" type="email" className="form-control" value={loginEmail} onChange={e => setLoginEmail(e.target.value)} required autoComplete="email" />
                </div>
                <div className="form-group">
                  <label htmlFor="admin-password">Master Password</label>
                  <input id="admin-password" type="password" className="form-control" value={loginPassword} onChange={e => setLoginPassword(e.target.value)} required autoComplete="current-password" />
                </div>
                <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={isSubmitting}>
                  {isSubmitting ? 'Authenticating...' : 'Enter Console'}
                </button>
              </form>
            </div>
          </div>
        )}

        {currentPage === 'dashboard' && isAuthenticated && (
          <ErrorBoundary>
            <Suspense fallback={<Loader message="Loading Admin Control Center..." />}>
              <AdminDashboard onAddNotification={addToast} />
            </Suspense>
          </ErrorBoundary>
        )}
      </main>

      <ToastStack toasts={toasts} />
    </div>
  );
}
