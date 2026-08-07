import React, { lazy, Suspense, useState, useEffect, useCallback, useRef } from 'react';
import {
  LogOut,
  LogIn,
  Layers,
  Send,
  PackageCheck,
  ArrowRight
} from 'lucide-react';
import { apiGet, apiPost, unwrapItem, clearTokens, storeAuthTokens } from './lib/api';
import { useToasts } from './hooks/useToasts';
import ToastStack from './components/ToastStack';
import Loader from './components/Loader';
import NotificationCenter from './components/NotificationCenter';
import ErrorBoundary from './components/ErrorBoundary';
import GetInTouch from './components/GetInTouch';

const CustomerDashboard = lazy(() => import('./components/CustomerDashboard'));

const PAGE_TITLES = {
  landing: 'ProjectSpark — Discover, Request & Build Projects',
  login: 'Sign In — ProjectSpark',
  dashboard: 'Dashboard — ProjectSpark',
  'get-in-touch': 'Get in Touch — ProjectSpark',
};

const isGetInTouchPath = () => window.location.pathname.replace(/\/+$/, '') === '/get-in-touch';

const JOURNEY_STEPS = [
  {
    icon: LogIn,
    title: 'Sign In',
    text: 'Create your account in seconds with email or Google.'
  },
  {
    icon: Layers,
    title: 'Select a Project',
    text: 'Pick a template and set your pages, style, and features.'
  },
  {
    icon: Send,
    title: 'Place Your Order',
    text: 'Send your request and confirm the details with us on WhatsApp.'
  },
  {
    icon: PackageCheck,
    title: 'Get It Delivered',
    text: 'Track progress in your workspace and receive the finished project.'
  }
];

export default function App() {
  const [currentPage, setCurrentPage] = useState(() => (isGetInTouchPath() ? 'get-in-touch' : 'landing'));
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const { toasts, addToast } = useToasts();

  const [authMode, setAuthMode] = useState('login');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleConnecting, setIsGoogleConnecting] = useState(false);

  // Single navigation entry point: keeps the URL in sync for the public
  // /get-in-touch route so refresh, deep links, and back/forward keep working
  // on static hosts (the rest of the app stays at '/').
  const navigateTo = useCallback((page) => {
    setCurrentPage(page);
    const targetPath = page === 'get-in-touch' ? '/get-in-touch' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await apiPost('/auth/logout', {}, { public: false });
    } catch (err) {
      console.error(err);
    } finally {
      clearTokens();
      setUser(null);
      navigateTo('landing');
      addToast('You have been signed out.');
    }
  }, [addToast, navigateTo]);

  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;

  const fetchSession = useCallback(async () => {
    try {
      const data = await apiGet('/auth/session');
      const currentUser = unwrapItem(data);
      if (!currentUser) {
        void handleLogout();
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
  }, [handleLogout]);

  useEffect(() => {
    const storedToken = sessionStorage.getItem('customer_token');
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

  // Back/forward navigation: restore the page from the URL.
  useEffect(() => {
    const handlePopState = () => {
      if (isGetInTouchPath()) {
        setCurrentPage('get-in-touch');
      } else {
        setCurrentPage(sessionStorage.getItem('customer_token') ? 'dashboard' : 'landing');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Keep the browser tab title aligned with the visible page.
  useEffect(() => {
    document.title = PAGE_TITLES[currentPage] || PAGE_TITLES.landing;
  }, [currentPage]);

  useEffect(() => {
    const queryParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const callbackToken = hashParams.get('token') || hashParams.get('access_token') || queryParams.get('token') || queryParams.get('access_token');
    if (callbackToken) {
      const callbackRole = hashParams.get('role') || queryParams.get('role');
      if (callbackRole && callbackRole !== 'customer') {
        window.history.replaceState({}, document.title, window.location.pathname);
        addToast('This portal is for customers. Admins please log in through the Admin Portal.');
        setAuthLoading(false);
        return;
      }
      storeAuthTokens({
        access_token: callbackToken,
        refresh_token: hashParams.get('refresh_token') || queryParams.get('refresh_token') || undefined,
      });
      window.history.replaceState({}, document.title, window.location.pathname);
      addToast('Signed in with Google successfully!');
      fetchSession();
    }
  }, [addToast, fetchSession]);

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    try {
      const data = await apiPost('/auth/forgot-password', { email: forgotEmail });
      addToast(data.message || 'Verification code sent to your email.');
      setAuthMode('reset');
    } catch (err) {
      console.error(err);
      addToast(err.message || 'Failed to send reset code');
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    try {
      const data = await apiPost('/auth/reset-password', {
        email: forgotEmail,
        code: resetCode,
        new_password: newPassword
      });
      addToast(data.message || 'Password reset successfully!');
      setLoginEmail(forgotEmail);
      setLoginPassword(newPassword);
      setAuthMode('login');
    } catch (err) {
      console.error(err);
      addToast(err.message || 'Reset failed');
    }
  };

  const handleEmailSignUp = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const data = await apiPost('/auth/signup', {
        email: loginEmail,
        password: loginPassword,
        name: loginEmail.split('@')[0]
      });
      storeAuthTokens(data);
      setUser(data);
      addToast('Account created! Welcome aboard.');
      setCurrentPage('dashboard');
    } catch (err) {
      console.error(err);
      addToast(err.message || 'Signup failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEmailLogin = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const data = await apiPost('/auth/login', {
        email: loginEmail,
        password: loginPassword
      });
      if (data.role !== 'customer') {
        addToast('This portal is for customers. Admins please log in through the Admin Portal.');
        return;
      }
      storeAuthTokens(data);
      setUser(data);
      addToast(`Welcome back, ${data.name}`);
      setCurrentPage('dashboard');
    } catch (err) {
      console.error(err);
      addToast(err.message || 'Login failed');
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
      const data = await apiGet('/auth/oauth/login?portal=customer', { public: true });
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

  const isAuthenticated = Boolean(sessionStorage.getItem('customer_token') && user);

  if (authLoading) {
    return <Loader fullScreen message="Loading your workspace..." />;
  }

  return (
    <div className="app-container">
      <header>
        <button type="button" className="logo" onClick={() => navigateTo(sessionStorage.getItem('customer_token') ? 'dashboard' : 'landing')}>
          <span>Project</span>Spark
        </button>

        <div className="flex-row-gap">
          {isAuthenticated ? (
            <>
              <button type="button" className="tab-btn" onClick={() => navigateTo('get-in-touch')}>Get in Touch</button>
              <NotificationCenter
                endpoint={`/notifications?recipient=${encodeURIComponent(user.email)}`}
                enabled={isAuthenticated}
                title="In-App Notifications"
                emptyText="No notifications."
              />

              <div className="flex-row-gap" style={{ borderLeft: '1px solid var(--border)', paddingLeft: '1rem' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)' }}>{user.name}</span>
                <button className="notification-bell" style={{ color: 'var(--error-dark)' }} onClick={handleLogout} aria-label="Logout">
                  <LogOut size={18} />
                </button>
              </div>
            </>
          ) : (
            <>
              <button className="tab-btn" onClick={() => navigateTo('landing')}>Home</button>
              <button className="tab-btn" onClick={() => navigateTo('get-in-touch')}>Get in Touch</button>
              <button className="btn btn-primary" onClick={() => navigateTo('login')}>Sign In</button>
            </>
          )}
        </div>
      </header>

      <main>
        {currentPage === 'landing' && (
          <div className="spacing-y-lg animate-fade-in-up" style={{ textAlign: 'center', padding: '3rem 0' }}>
            <span style={{ color: 'var(--accent)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', fontSize: '0.9rem' }}>
              Custom Projects, Built for You
            </span>
            <h1 style={{ fontSize: '3.6rem', fontWeight: 800, lineHeight: 1.1, color: 'var(--text-primary)', maxWidth: '800px', margin: '0.5rem auto 1.5rem auto' }}>
              Bring your technical projects to life, <span>instantly.</span>
            </h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '1.2rem', maxWidth: '600px', margin: '0 auto 2rem auto' }}>
              Got a project deadline coming up?<br />
              Don’t worry. We’ve got you covered.<br />
              Tell us what you need.<br />
              That’s it. We take care of the rest.<br />
              Your project, ready in hours.<br />
              <span style={{ display: 'inline-block', marginTop: '0.75rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                From deadline pressure to a project you’re proud to submit.
              </span>
            </p>
            <button className="btn btn-primary" style={{ padding: '1rem 2.2rem', fontSize: '1.05rem' }} onClick={() => navigateTo(sessionStorage.getItem('customer_token') ? 'dashboard' : 'login')}>
              Browse Projects <ArrowRight size={18} />
            </button>

            <section className="journey-section" aria-labelledby="journey-heading">
              <span className="journey-eyebrow">How It Works</span>
              <h2 id="journey-heading" className="journey-title">From first click to final delivery</h2>
              <ol className="journey">
                {JOURNEY_STEPS.map(({ icon: Icon, title, text }) => (
                  <li className="journey-step" key={title}>
                    <div className="journey-node" aria-hidden="true"><Icon size={24} /></div>
                    <h3>{title}</h3>
                    <p>{text}</p>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        )}

        {currentPage === 'login' && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '3rem 0' }} className="animate-fade-in-up">
            <div className="card" style={{ width: '100%', maxWidth: '440px' }}>
              <h2 className="card-title" style={{ textAlign: 'center', fontSize: '1.8rem', marginBottom: '0.5rem' }}>Welcome to ProjectSpark</h2>
              <p className="card-subtitle" style={{ textAlign: 'center' }}>Sign in to request projects, get instant price estimates, and track your orders.</p>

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
                {isGoogleConnecting ? 'Connecting to Google…' : 'Continue with Google'}
              </button>

              <div style={{ borderTop: '1px solid var(--border)', padding: '1.5rem 0 0 0', marginTop: '1rem' }}>
                <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.5rem', justifyContent: 'center' }}>
                  <button
                    type="button"
                    className={`tab-btn ${authMode === 'login' ? 'active' : ''}`}
                    onClick={() => setAuthMode('login')}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${authMode === 'signup' ? 'active' : ''}`}
                    onClick={() => setAuthMode('signup')}
                  >
                    Sign Up
                  </button>
                </div>

                {authMode === 'login' && (
                  <form onSubmit={handleEmailLogin} className="spacing-y-md">
                    <div className="form-group">
                      <label htmlFor="cust-email">Email Address</label>
                      <input id="cust-email" type="email" className="form-control" value={loginEmail} onChange={e => setLoginEmail(e.target.value)} required autoComplete="email" />
                    </div>
                    <div className="form-group">
                      <label htmlFor="cust-password">Password</label>
                      <input id="cust-password" type="password" className="form-control" value={loginPassword} onChange={e => setLoginPassword(e.target.value)} required autoComplete="current-password" />
                    </div>
                    <div style={{ textAlign: 'right', marginTop: '-0.5rem', marginBottom: '0.5rem' }}>
                      <button
                        type="button"
                        style={{ background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', fontSize: '0.8rem', padding: 0 }}
                        onClick={() => { setForgotEmail(loginEmail); setAuthMode('forgot'); }}
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={isSubmitting}>
                      {isSubmitting ? 'Signing in...' : 'Sign In'}
                    </button>
                  </form>
                )}

                {authMode === 'signup' && (
                  <form onSubmit={handleEmailSignUp} className="spacing-y-md">
                    <div className="form-group">
                      <label htmlFor="signup-email">Email Address</label>
                      <input id="signup-email" type="email" className="form-control" placeholder="e.g. john@domain.com" value={loginEmail} onChange={e => setLoginEmail(e.target.value)} required autoComplete="email" />
                    </div>
                    <div className="form-group">
                      <label htmlFor="signup-password">Password</label>
                      <input id="signup-password" type="password" className="form-control" placeholder="Min 8 characters" value={loginPassword} onChange={e => setLoginPassword(e.target.value)} required minLength={6} autoComplete="new-password" />
                    </div>
                    <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={isSubmitting}>
                      {isSubmitting ? 'Creating Account...' : 'Create Account'}
                    </button>
                  </form>
                )}

                {authMode === 'forgot' && (
                  <form onSubmit={handleForgotPassword} className="spacing-y-md animate-fade-in">
                    <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
                      Enter your email address and we will send you a 6-digit verification code to reset your password.
                    </p>
                    <div className="form-group">
                      <label htmlFor="forgot-email">Email Address</label>
                      <input id="forgot-email" type="email" className="form-control" value={forgotEmail} onChange={e => setForgotEmail(e.target.value)} placeholder="e.g. john@domain.com" required autoComplete="email" />
                    </div>
                    <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
                      Send Verification Code
                    </button>
                    <button type="button" className="btn btn-secondary" style={{ width: '100%', marginTop: '0.5rem' }} onClick={() => setAuthMode('login')}>
                      Back to Login
                    </button>
                  </form>
                )}

                {authMode === 'reset' && (
                  <form onSubmit={handleResetPassword} className="spacing-y-md animate-fade-in">
                    <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
                      Enter the 6-digit code sent to <strong>{forgotEmail}</strong> and choose your new password.
                    </p>
                    <div className="form-group">
                      <label htmlFor="reset-code">Verification Code</label>
                      <input id="reset-code" type="text" className="form-control" value={resetCode} onChange={e => setResetCode(e.target.value)} placeholder="6-digit code" required />
                    </div>
                    <div className="form-group">
                      <label htmlFor="reset-password">New Password</label>
                      <input id="reset-password" type="password" className="form-control" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="Min 8 characters" required minLength={6} autoComplete="new-password" />
                    </div>
                    <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
                      Reset Password
                    </button>
                    <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
                      <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setAuthMode('forgot')}>
                        Resend Code
                      </button>
                      <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setAuthMode('login')}>
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        )}

        {currentPage === 'get-in-touch' && (
          <ErrorBoundary>
            <GetInTouch onExplore={() => navigateTo(sessionStorage.getItem('customer_token') ? 'dashboard' : 'landing')} />
          </ErrorBoundary>
        )}

        {currentPage === 'dashboard' && isAuthenticated && (
          <ErrorBoundary>
            <Suspense fallback={<Loader message="Loading your workspace..." />}>
              <CustomerDashboard customerEmail={user.email} onAddNotification={addToast} />
            </Suspense>
          </ErrorBoundary>
        )}
      </main>

      <ToastStack toasts={toasts} />

      <footer className="site-footer">
        <div className="site-footer-inner">
          <span><strong>ProjectSpark</strong> © 2026. Custom Student Portals.</span>
          <button type="button" className="footer-link" onClick={() => navigateTo('get-in-touch')}>Get in Touch</button>
        </div>
      </footer>
    </div>
  );
}
