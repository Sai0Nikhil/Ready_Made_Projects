import React, { useState, useEffect } from 'react';
import { 
  Bell, 
  LogOut, 
  BookOpen, 
  Layers, 
  Clock, 
  User, 
  Settings, 
  Send, 
  Plus, 
  Eye, 
  CheckCircle,
  AlertTriangle,
  Mail,
  Sparkles,
  ArrowRight,
  Shield,
  Upload,
  Info,
  DollarSign
} from 'lucide-react';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000/api';

export default function App() {
  // Navigation State
  const [currentPage, setCurrentPage] = useState('landing'); // landing, login, auth-callback, dashboard, courses, projects, submit-specs, my-requests
  
  // Authentication State
  const [token, setToken] = useState(localStorage.getItem('customer_token') || '');
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  
  // Login Form States
  const [loginEmail, setLoginEmail] = useState('');
  const [loginRole, setLoginRole] = useState('customer');

  // Business Data States
  const [courses, setCourses] = useState([]);
  const [projects, setProjects] = useState([]);
  const [requests, setRequests] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);
  const [toasts, setToasts] = useState([]);

  // Form specifications
  const [selectedFloatProject, setSelectedFloatProject] = useState(null);
  const [customTitle, setCustomTitle] = useState('');
  const [colors, setColors] = useState('Pale skin color theme');
  const [colorType, setColorType] = useState('standard');
  const [features, setFeatures] = useState([]);
  const [featureInput, setFeatureInput] = useState('');
  const [numPages, setNumPages] = useState(5);
  const [urgency, setUrgency] = useState('standard');
  const [customReqs, setCustomReqs] = useState('');

  // Negotiation states
  const [negotiatingReqId, setNegotiatingReqId] = useState(null);
  const [counterPrice, setCounterPrice] = useState('');
  const [negMessage, setNegMessage] = useState('');

  // Toast Helper
  const addToast = (message) => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, message }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4000);
  };

  // --- AUTH ROUTING AND CHECKS ---
  useEffect(() => {
    // Parse URL for OAuth callback redirects
    const params = new URLSearchParams(window.location.search);
    const callbackToken = params.get('token');
    const callbackRole = params.get('role');
    const callbackEmail = params.get('email');
    const callbackName = params.get('name');

    if (callbackToken && window.location.pathname.includes('auth-callback') || callbackToken && currentPage === 'landing') {
      localStorage.setItem('customer_token', callbackToken);
      setToken(callbackToken);
      // Clean query params
      window.history.replaceState({}, document.title, window.location.pathname);
      addToast('Successfully authenticated via Google OAuth!');
      setCurrentPage('dashboard');
    }
  }, [currentPage]);

  const fetchSession = async (userToken) => {
    try {
      const res = await fetch(`${API_BASE}/auth/session`, {
        headers: { 'Authorization': `Bearer ${userToken}` }
      });
      if (res.ok) {
        const data = await res.json();
        setUser(data);
        if (currentPage === 'landing' || currentPage === 'login') {
          setCurrentPage('dashboard');
        }
      } else {
        // Revoke state
        handleLogout();
      }
    } catch (err) {
      console.error(err);
      handleLogout();
    } finally {
      setAuthLoading(false);
    }
  };

  useEffect(() => {
    if (token) {
      fetchSession(token);
    } else {
      setAuthLoading(false);
    }
  }, [token]);

  const handleLogout = () => {
    localStorage.removeItem('customer_token');
    setToken('');
    setUser(null);
    setCurrentPage('landing');
    addToast('Logged out of session.');
  };

  const [authMode, setAuthMode] = useState('login'); // login, signup, forgot, reset
  const [loginPassword, setLoginPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(`${API_BASE}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: forgotEmail })
      });
      const data = await res.json();
      if (res.ok) {
        addToast(data.message || 'Verification code sent to your email.');
        setAuthMode('reset');
      } else {
        alert(data.detail || 'Failed to send reset code');
      }
    } catch (err) {
      console.error(err);
      alert('Error requesting reset code');
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(`${API_BASE}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: forgotEmail,
          code: resetCode,
          new_password: newPassword
        })
      });
      const data = await res.json();
      if (res.ok) {
        addToast(data.message || 'Password reset successfully!');
        setLoginEmail(forgotEmail);
        setLoginPassword(newPassword);
        setAuthMode('login');
      } else {
        alert(data.detail || 'Reset failed');
      }
    } catch (err) {
      console.error(err);
      alert('Error resetting password');
    }
  };

  const handleEmailSignUp = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: loginEmail,
          password: loginPassword,
          name: loginEmail.split('@')[0],
          role: 'customer'
        })
      });
      const data = await res.json();
      if (res.ok) {
        localStorage.setItem('customer_token', data.session_token);
        setToken(data.session_token);
        setUser(data);
        addToast('Account created! Welcome aboard.');
        setCurrentPage('dashboard');
      } else {
        alert(data.detail || 'Signup failed');
      }
    } catch (err) {
      console.error(err);
      alert('Error during signup. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEmailLogin = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: loginEmail,
          password: loginPassword
        })
      });
      const data = await res.json();
      if (res.ok) {
        if (data.role !== 'customer') {
          alert('This portal is for customers. Admins please log in through the Admin Portal.');
          return;
        }
        localStorage.setItem('customer_token', data.session_token);
        setToken(data.session_token);
        setUser(data);
        addToast(`Welcome back, ${data.name}`);
        setCurrentPage('dashboard');
      } else {
        alert(data.detail || 'Login failed');
      }
    } catch (err) {
      console.error(err);
      alert('Error during login. Is the server running?');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/oauth/login?portal=customer`);
      const data = await res.json();
      if (data.use_mock) {
        alert(data.message);
      } else {
        window.location.href = data.url;
      }
    } catch (err) {
      console.error(err);
      alert('OAuth initialization error.');
    }
  };

  // --- CORE DATA FETCHING ---
  const loadWorkspaceData = async () => {
    if (!token) return;
    try {
      const headers = { 'Authorization': `Bearer ${token}` };
      const [coursesRes, projectsRes, requestsRes, notifRes] = await Promise.all([
        fetch(`${API_BASE}/courses`, { headers }).then(r => r.json()),
        fetch(`${API_BASE}/projects`, { headers }).then(r => r.json()),
        fetch(`${API_BASE}/requests`, { headers }).then(r => r.json()),
        fetch(`${API_BASE}/notifications?recipient=${user?.email || 'client@example.com'}`, { headers }).then(r => r.json())
      ]);

      if (Array.isArray(coursesRes)) setCourses(coursesRes);
      if (Array.isArray(projectsRes)) setProjects(projectsRes);
      if (Array.isArray(requestsRes)) setRequests(requestsRes);
      if (Array.isArray(notifRes)) setNotifications(notifRes);
    } catch (err) {
      console.error('Error loading data:', err);
    }
  };

  useEffect(() => {
    if (token && user) {
      loadWorkspaceData();
      const interval = setInterval(loadWorkspaceData, 5000);
      return () => clearInterval(interval);
    }
  }, [token, user]);

  // --- BUSINESS LOGIC ACTIONS ---

  const handleSelectProject = (proj) => {
    setSelectedFloatProject(proj);
    setCustomTitle(proj.title);
    if (proj.category.toLowerCase().includes('web')) {
      setFeatures(['User Login/Auth', 'Responsive UI Layout', 'Contact/Request forms']);
    } else if (proj.category.toLowerCase().includes('ml')) {
      setFeatures(['Data Processing Script', 'Inference REST API', 'Prediction Dashboard']);
    } else {
      setFeatures(['Interactive UI', 'Local Database storage']);
    }
    setCurrentPage('submit-specs');
    addToast(`Prefilled specs for ${proj.title}`);
  };

  const handleAddFeature = (e) => {
    e.preventDefault();
    if (featureInput.trim() && !features.includes(featureInput.trim())) {
      setFeatures([...features, featureInput.trim()]);
      setFeatureInput('');
    }
  };

  const handleRemoveFeature = (feat) => {
    setFeatures(features.filter(f => f !== feat));
  };

  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    if (!customTitle) {
      alert('Please enter a project title.');
      return;
    }

    const payload = {
      project_id: selectedFloatProject ? selectedFloatProject._id : null,
      project_title: customTitle,
      customer_name: user?.name || 'Customer User',
      customer_email: user?.email || 'client@example.com',
      specs: {
        colors: colors,
        color_type: colorType,
        features: features,
        num_features: features.length,
        num_pages: parseInt(numPages),
        urgency: urgency,
        custom_requirements: customReqs
      }
    };

    try {
      const res = await fetch(`${API_BASE}/requests`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.ok) {
        addToast('Project proposal submitted successfully!');
        setCustomTitle('');
        setSelectedFloatProject(null);
        setFeatures([]);
        setCustomReqs('');
        loadWorkspaceData();
        setCurrentPage('my-requests');
      } else {
        alert('Submission failed: ' + data.detail);
      }
    } catch (err) {
      console.error(err);
      alert('Error submitting project.');
    }
  };

  const handleRespondEstimate = async (requestId, action) => {
    try {
      const res = await fetch(`${API_BASE}/requests/${requestId}/respond`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ action })
      });
      if (res.ok) {
        addToast(`You ${action === 'accept' ? 'accepted' : 'rejected'} the price proposal.`);
        loadWorkspaceData();
      } else {
        const data = await res.json();
        alert(data.detail);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleNegotiateEstimate = async (requestId) => {
    if (!counterPrice || isNaN(counterPrice)) {
      alert('Please input a numeric counter bid.');
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/requests/${requestId}/respond`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          action: 'negotiate',
          counter_price: parseFloat(counterPrice),
          message: negMessage
        })
      });
      if (res.ok) {
        addToast('Counter offer sent to Administrator.');
        setNegotiatingReqId(null);
        setCounterPrice('');
        setNegMessage('');
        loadWorkspaceData();
      } else {
        const data = await res.json();
        alert(data.detail);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleMarkNotifRead = async (id) => {
    try {
      await fetch(`${API_BASE}/notifications/${id}/read`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      setNotifications(prev => prev.map(n => n._id === id ? { ...n, read: true } : n));
    } catch (err) {
      console.error(err);
    }
  };

  const unreadNotifs = notifications.filter(n => !n.read).length;

  if (authLoading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FDFBF7' }}>
        <div style={{ border: '4px solid #F5E6D8', borderTop: '4px solid #CC6744', borderRadius: '50%', width: '40px', height: '40px', animation: 'spin 1s linear infinite' }} />
        <span style={{ marginTop: '1rem', fontStyle: 'italic', color: '#7A6C67' }}>Verifying customer session...</span>
        <style>{`@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  return (
    <div className="app-container">
      {/* HEADER SECTION */}
      <header>
        <div className="logo" style={{ cursor: 'pointer' }} onClick={() => setCurrentPage(token ? 'dashboard' : 'landing')}>
          <span>ReadyMade</span> Projects
        </div>
        
        <div className="flex-row-gap">
          {token && user ? (
            <>
              <button className="tab-btn" onClick={() => setCurrentPage('dashboard')}>Dashboard</button>
              <button className="tab-btn" onClick={() => setCurrentPage('courses')}>Courses</button>
              <button className="tab-btn" onClick={() => setCurrentPage('projects')}>Projects</button>
              <button className="tab-btn" onClick={() => setCurrentPage('my-requests')}>My Orders</button>
              
              {/* Notification dropdown */}
              <div style={{ position: 'relative' }}>
                <button className="notification-bell" onClick={() => setShowNotifDropdown(!showNotifDropdown)}>
                  <Bell size={20} />
                  {unreadNotifs > 0 && <span className="bell-badge" />}
                </button>
                {showNotifDropdown && (
                  <div className="notification-dropdown">
                    <h4 style={{ fontSize: '0.9rem', marginBottom: '0.5rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.4rem' }}>
                      In-App Notifications
                    </h4>
                    {notifications.length === 0 ? (
                      <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>No notifications.</p>
                    ) : (
                      notifications.map(n => (
                        <div key={n._id} onClick={() => handleMarkNotifRead(n._id)} className={`notification-item ${!n.read ? 'unread' : ''}`}>
                          <div style={{ fontWeight: 600 }}>{n.title}</div>
                          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* User info & Logout */}
              <div className="flex-row-gap" style={{ borderLeft: '1px solid var(--border)', paddingLeft: '1rem' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)' }}>{user.name}</span>
                <button className="notification-bell" style={{ color: 'var(--error-dark)' }} onClick={handleLogout}>
                  <LogOut size={18} />
                </button>
              </div>
            </>
          ) : (
            <>
              <button className="tab-btn" onClick={() => setCurrentPage('landing')}>Home</button>
              <button className="btn btn-primary" onClick={() => setCurrentPage('login')}>Sign In</button>
            </>
          )}
        </div>
      </header>

      {/* MAIN CONTAINER */}
      <main>
        {/* --- PAGE 1: PUBLIC LANDING PAGE --- */}
        {currentPage === 'landing' && (
          <div className="spacing-y-lg animate-fade-in-up" style={{ textAlign: 'center', padding: '3rem 0' }}>
            <span style={{ color: 'var(--accent)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', fontSize: '0.9rem' }}>
              Academic & Prototype Engineering
            </span>
            <h1 style={{ fontSize: '3.6rem', fontWeight: 800, lineHeight: 1.1, color: 'var(--text-primary)', maxWidth: '800px', margin: '0.5rem auto 1.5rem auto' }}>
              Bring your technical projects to life, <span>instantly.</span>
            </h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '1.2rem', maxWidth: '600px', margin: '0 auto 2rem auto' }}>
              Select vetted project templates, customize specific feature matrices, generate machine learning price predictions, and track your builds in real-time.
            </p>
            <button className="btn btn-primary" style={{ padding: '1rem 2.2rem', fontSize: '1.05rem' }} onClick={() => setCurrentPage(token ? 'dashboard' : 'login')}>
              Explore Student Portal <ArrowRight size={18} />
            </button>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1.5rem', marginTop: '4rem', textAlign: 'left' }}>
              <div className="card">
                <Shield size={32} color="var(--accent)" style={{ marginBottom: '1rem' }} />
                <h3 className="card-title">Vetted Coursework</h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>Projects map directly to curriculum learning paths and standard floating code formats.</p>
              </div>
              <div className="card">
                <Sparkles size={32} color="var(--accent)" style={{ marginBottom: '1rem' }} />
                <h3 className="card-title">RandomForest Estimator</h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>Our server-side ensemble tree calculates recommended quotes instantly based on pages and complexity.</p>
              </div>
              <div className="card">
                <Clock size={32} color="var(--accent)" style={{ marginBottom: '1rem' }} />
                <h3 className="card-title">SMTP Live Delivery</h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>Receive automatic SMTP email alerts at every step: price offers, workspace activation, and final source code delivery.</p>
              </div>
            </div>
          </div>
        )}

        {/* --- PAGE 2: PUBLIC LOGIN PAGE --- */}
        {currentPage === 'login' && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '3rem 0' }} className="animate-fade-in-up">
            <div className="card" style={{ width: '100%', maxWidth: '440px' }}>
              <h2 className="card-title" style={{ textAlign: 'center', fontSize: '1.8rem', marginBottom: '0.5rem' }}>Access Portal</h2>
              <p className="card-subtitle" style={{ textAlign: 'center' }}>Sign in to coordinate project specifications and timeline updates.</p>
              
              <button 
                onClick={handleGoogleLogin} 
                className="btn btn-secondary" 
                style={{ width: '100%', display: 'flex', gap: '0.75rem', justifyContent: 'center', margin: '1rem 0 1.5rem 0', padding: '0.85rem' }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M23.7 12.3c0-.8-.1-1.7-.2-2.5H12v4.8h6.6c-.3 1.5-1.1 2.8-2.4 3.7v3.1h3.9c2.3-2.1 3.6-5.2 3.6-9.1z"/>
                  <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3.1c-1.1.7-2.5 1.2-4.1 1.2-3.2 0-5.8-2.1-6.8-5H1.2v3.2C3.2 21.4 7.3 24 12 24z"/>
                  <path fill="#FBBC05" d="M5.2 14.2c-.3-.8-.4-1.8-.4-2.7s.1-1.9.4-2.7V5.6H1.2C.4 7.2 0 9.1 0 11.2s.4 4 1.2 5.6l4-3.2z"/>
                  <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C17.9 1.2 15.2 0 12 0 7.3 0 3.2 2.6 1.2 6.6l4 3.2c1-2.9 3.6-5 6.8-5z"/>
                </svg>
                Sign in with Google OAuth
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
                    Sign Up (Register)
                  </button>
                </div>
                
                {authMode === 'login' && (
                  <form onSubmit={handleEmailLogin} className="spacing-y-md">
                    <div className="form-group">
                      <label>Email Address</label>
                      <input type="email" className="form-control" value={loginEmail} onChange={e => setLoginEmail(e.target.value)} required />
                    </div>
                    <div className="form-group">
                      <label>Password</label>
                      <input type="password" className="form-control" value={loginPassword} onChange={e => setLoginPassword(e.target.value)} required />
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
                      {isSubmitting ? 'Signing in...' : 'Login to Workspace'}
                    </button>
                  </form>
                )}

                {authMode === 'signup' && (
                  <form onSubmit={handleEmailSignUp} className="spacing-y-md">
                    <div className="form-group">
                      <label>Email Address</label>
                      <input type="email" className="form-control" placeholder="e.g. john@domain.com" value={loginEmail} onChange={e => setLoginEmail(e.target.value)} required />
                    </div>
                    <div className="form-group">
                      <label>Password</label>
                      <input type="password" className="form-control" placeholder="Min 6 characters" value={loginPassword} onChange={e => setLoginPassword(e.target.value)} required minLength={6} />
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
                      <label>Email Address</label>
                      <input type="email" className="form-control" value={forgotEmail} onChange={e => setForgotEmail(e.target.value)} placeholder="e.g. john@domain.com" required />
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
                      <label>Verification Code</label>
                      <input type="text" className="form-control" value={resetCode} onChange={e => setResetCode(e.target.value)} placeholder="6-digit code" required />
                    </div>
                    <div className="form-group">
                      <label>New Password</label>
                      <input type="password" className="form-control" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="Min 6 characters" required />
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

        {/* --- PAGE 4: CUSTOMER DASHBOARD HOME --- */}
        {currentPage === 'dashboard' && token && user && (
          <div className="spacing-y-lg animate-fade-in">
            <div className="card" style={{ backgroundColor: 'var(--bg-secondary)', border: 'none' }}>
              <h2 style={{ fontSize: '2rem', marginBottom: '0.25rem' }}>Welcome back, {user.name}!</h2>
              <p style={{ color: 'var(--text-secondary)' }}>Account Email: {user.email} • Role: {user.role}</p>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1.5rem' }}>
              <div className="card" style={{ cursor: 'pointer' }} onClick={() => setCurrentPage('courses')}>
                <BookOpen size={24} color="var(--accent)" style={{ marginBottom: '0.75rem' }} />
                <h3>Study Curriculum</h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                  {courses.length} courses loaded. Browse tags & syllabus plans.
                </p>
              </div>
              <div className="card" style={{ cursor: 'pointer' }} onClick={() => setCurrentPage('projects')}>
                <Layers size={24} color="var(--accent)" style={{ marginBottom: '0.75rem' }} />
                <h3>Float Templates</h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                  Select from {projects.length} project baselines to submit custom requirements.
                </p>
              </div>
              <div className="card" style={{ cursor: 'pointer' }} onClick={() => setCurrentPage('my-requests')}>
                <Clock size={24} color="var(--accent)" style={{ marginBottom: '0.75rem' }} />
                <h3>My Active Orders</h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                  Track your {requests.length} requests in real-time. Review quotes & pay.
                </p>
              </div>
            </div>

            <div className="card">
              <h3 className="card-title">Recent Activity Logs</h3>
              <div className="spacing-y-md" style={{ marginTop: '1rem' }}>
                {requests.slice(0, 3).map(r => (
                  <div key={r._id} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.75rem', borderBottom: '1px solid var(--border)' }}>
                    <span style={{ fontWeight: 600 }}>{r.project_title}</span>
                    <span className={`badge badge-${r.status}`}>{r.status}</span>
                  </div>
                ))}
                {requests.length === 0 && <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>No orders placed yet.</p>}
              </div>
            </div>
          </div>
        )}

        {/* --- PAGE 5: BROWSE COURSES --- */}
        {currentPage === 'courses' && (
          <div className="spacing-y-lg animate-fade-in">
            <h2 style={{ fontSize: '1.8rem' }}>Academic Curriculums</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '1.5rem' }}>
              {courses.map(course => (
                <div key={course._id} className="card">
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--accent)', display: 'block', marginBottom: '0.5rem' }}>
                    {course.duration}
                  </span>
                  <h3 className="card-title">{course.title}</h3>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1rem' }}>{course.description}</p>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    {course.tags.map((t, idx) => (
                      <span key={idx} style={{ padding: '0.2rem 0.6rem', fontSize: '0.75rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '6px', fontWeight: 600 }}>
                        #{t}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
              {courses.length === 0 && <p style={{ color: 'var(--text-secondary)' }}>No courses published by admin yet.</p>}
            </div>
          </div>
        )}

        {/* --- PAGE 6: BROWSE PROJECTS --- */}
        {currentPage === 'projects' && (
          <div className="spacing-y-lg animate-fade-in">
            <h2 style={{ fontSize: '1.8rem' }}>Floated Projects Directory</h2>
            <p style={{ color: 'var(--text-secondary)', marginTop: '-1.5rem' }}>Select a baseline project template to configure with your customized features.</p>
            
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '1.5rem' }}>
              {projects.map(proj => (
                <div key={proj._id} className="card">
                  <h3 className="card-title">{proj.title}</h3>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1.25rem' }}>{proj.description}</p>
                  <div className="flex-row-between">
                    <span style={{ fontSize: '0.8rem', backgroundColor: 'var(--bg-secondary)', padding: '0.25rem 0.75rem', borderRadius: '6px', textTransform: 'capitalize', fontWeight: 600 }}>
                      {proj.category} • {proj.base_complexity}
                    </span>
                    <button className="btn btn-primary" onClick={() => handleSelectProject(proj)}>
                      Customize Project
                    </button>
                  </div>
                </div>
              ))}
              {projects.length === 0 && (
                <div className="card" style={{ gridColumn: 'span 2', textAlign: 'center', padding: '3rem', borderStyle: 'dashed' }}>
                  <p style={{ color: 'var(--text-secondary)', marginBottom: '1rem' }}>No templates floated yet. Submit a custom requirement proposal directly below.</p>
                  <button className="btn btn-primary" onClick={() => { setSelectedFloatProject(null); setCurrentPage('submit-specs'); }}>
                    Submit Custom Spec Proposal
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* --- PAGE 7: SUBMIT SPECIFICATIONS FORM --- */}
        {currentPage === 'submit-specs' && (
          <div className="spacing-y-lg animate-fade-in" style={{ maxWidth: '800px', margin: '0 auto' }}>
            <div className="card">
              <h2 className="card-title">Project Customization Sheet</h2>
              <p className="card-subtitle">
                {selectedFloatProject ? `Configuring specifications for floated template: ${selectedFloatProject.title}` : 'Describing baseline settings for a custom project idea.'}
              </p>

              <form onSubmit={handleSubmitRequest} className="spacing-y-md">
                <div className="form-group">
                  <label>Project Title</label>
                  <input type="text" className="form-control" value={customTitle} onChange={e => setCustomTitle(e.target.value)} placeholder="e.g. Image Recognition API" required />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div className="form-group">
                    <label>Colors / Visual Palette</label>
                    <input type="text" className="form-control" value={colors} onChange={e => setColors(e.target.value)} required />
                    <div style={{ display: 'flex', gap: '1rem', marginTop: '0.5rem' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.8rem', cursor: 'pointer' }}>
                        <input type="radio" checked={colorType === 'standard'} onChange={() => setColorType('standard')} /> Standard Styling
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.8rem', cursor: 'pointer' }}>
                        <input type="radio" checked={colorType === 'custom'} onChange={() => setColorType('custom')} /> Premium Custom Colors
                      </label>
                    </div>
                  </div>

                  <div className="form-group">
                    <label>Urgency Level</label>
                    <select className="form-control" value={urgency} onChange={e => setUrgency(e.target.value)}>
                      <option value="standard">Standard Execution (2-3 days from start)</option>
                      <option value="urgent">Urgent Delivery (+ ₹200.00)</option>
                    </select>
                  </div>
                </div>

                {/* Range pages */}
                <div className="estimator-slider-container">
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', fontWeight: 700 }}>
                    <span>Target Number of Screens / Pages</span>
                    <span style={{ color: 'var(--accent)' }}>{numPages} Screens</span>
                  </div>
                  <input type="range" min="1" max="15" className="estimator-slider" value={numPages} onChange={e => setNumPages(e.target.value)} />
                </div>

                {/* Features builder */}
                <div className="form-group">
                  <label>Features Checklist</label>
                  <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
                    <input type="text" className="form-control" placeholder="e.g. Export to Excel" value={featureInput} onChange={e => setFeatureInput(e.target.value)} />
                    <button type="button" className="btn btn-secondary" onClick={handleAddFeature}>Add feature</button>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    {features.map((f, i) => (
                      <span key={i} style={{ backgroundColor: 'var(--bg-secondary)', padding: '0.35rem 0.85rem', borderRadius: '99px', fontSize: '0.8rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                        {f} <button type="button" onClick={() => handleRemoveFeature(f)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontWeight: 'bold' }}>×</button>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="form-group">
                  <label>Custom Requirements (Notes)</label>
                  <textarea className="form-control" rows="3" placeholder="Provide description details..." value={customReqs} onChange={e => setCustomReqs(e.target.value)} />
                </div>

                <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem' }}>
                  <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
                    Submit Proposal Order
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => setCurrentPage('projects')}>
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* --- PAGE 8: MY REQUESTS & PAYMENT QR PORTAL --- */}
        {currentPage === 'my-requests' && (
          <div className="spacing-y-lg animate-fade-in">
            <h2 style={{ fontSize: '1.8rem' }}>My Order Status & Tracking</h2>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              {requests.map(req => {
                // Timeline calculation
                const states = ['requested', 'offered', 'approved', 'started', 'delivered'];
                const labels = { requested: 'Proposal', offered: 'Pricing', approved: 'Approved', started: 'Building', delivered: 'Completed' };
                let activeIdx = states.indexOf(req.status);
                if (req.status === 'rejected' || req.status === 'negotiating') activeIdx = 1;

                return (
                  <div key={req._id} className="card" style={{ borderLeft: req.status === 'negotiating' ? '6px solid var(--accent)' : '1px solid var(--border)' }}>
                    <div className="flex-row-between">
                      <div>
                        <h3 className="card-title">{req.project_title}</h3>
                        <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Submitted: {new Date(req.created_at).toLocaleDateString()}</p>
                      </div>
                      <span className={`badge badge-${req.status}`}>{req.status}</span>
                    </div>

                    {/* Proposal Action Block */}
                    {req.status === 'offered' && (
                      <div style={{ marginTop: '1.25rem', padding: '1.25rem', backgroundColor: 'var(--warning)', borderRadius: '12px', borderLeft: '4px solid var(--warning-dark)' }}>
                        <h4 style={{ color: 'var(--warning-dark)', marginBottom: '0.25rem' }}>Final Price Proposal: ₹{req.admin_final_price.toFixed(2)}</h4>
                        <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Review estimate quote. Accept to trigger QR UPI payment, or input a negotiation counter price.</p>
                        
                        <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.75rem' }}>
                          <button className="btn btn-success" style={{ padding: '0.5rem 1.25rem', fontSize: '0.8rem' }} onClick={() => handleRespondEstimate(req._id, 'accept')}>
                            Accept & Pay
                          </button>
                          <button className="btn btn-secondary" style={{ padding: '0.5rem 1.25rem', fontSize: '0.8rem' }} onClick={() => setNegotiatingReqId(req._id)}>
                            Negotiate
                          </button>
                          <button className="btn btn-danger" style={{ padding: '0.5rem 1.25rem', fontSize: '0.8rem' }} onClick={() => handleRespondEstimate(req._id, 'reject')}>
                            Reject Offer
                          </button>
                        </div>

                        {/* Negotiation input block */}
                        {negotiatingReqId === req._id && (
                          <div style={{ borderTop: '1px solid var(--border)', marginTop: '1.25rem', paddingTop: '1.25rem' }} className="animate-fade-in">
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '1rem', marginBottom: '0.75rem' }}>
                              <div className="form-group" style={{ marginBottom: 0 }}>
                                <label>Counter Price (₹)</label>
                                <input type="number" className="form-control" style={{ padding: '0.5rem' }} placeholder="e.g. 800" value={counterPrice} onChange={e => setCounterPrice(e.target.value)} />
                              </div>
                              <div className="form-group" style={{ marginBottom: 0 }}>
                                <label>Message details</label>
                                <input type="text" className="form-control" style={{ padding: '0.5rem' }} placeholder="Why this price?" value={negMessage} onChange={e => setNegMessage(e.target.value)} />
                              </div>
                            </div>
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                              <button className="btn btn-primary" style={{ padding: '0.5rem 1.25rem', fontSize: '0.8rem' }} onClick={() => handleNegotiateEstimate(req._id)}>Send Counter</button>
                              <button className="btn btn-secondary" style={{ padding: '0.5rem 1.25rem', fontSize: '0.8rem' }} onClick={() => { setNegotiatingReqId(null); setCounterPrice(''); setNegMessage(''); }}>Cancel</button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Negotiating notice */}
                    {req.status === 'negotiating' && (
                      <div style={{ marginTop: '1.25rem', padding: '1.25rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '12px' }}>
                        <p style={{ fontWeight: 600, fontSize: '0.9rem' }}>Counter-Bid Pending: ₹{req.counter_price?.toFixed(2)}</p>
                        <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Waiting for the administrator to review and update pricing. Message: "{req.negotiation_message}"</p>
                      </div>
                    )}

                    {/* QR Code payment approved state */}
                    {req.status === 'approved' && (
                      <div className="qr-container animate-fade-in">
                        <h4 style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                          Scan to Complete Payment
                        </h4>
                        <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: '0.25rem 0 1.25rem 0', textAlign: 'center' }}>
                          Verify quote total of <strong>₹{req.admin_final_price.toFixed(2)}</strong>. Work starts once verified.
                        </p>
                        <div className="qr-code-placeholder">
                          {/* Render dynamic payment QR code SVG */}
                          <svg width="120" height="120" viewBox="0 0 29 29" style={{ shapeRendering: 'crispEdges' }}>
                            <path fill="black" d="M0 0h7v7H0zm1 1v5h5V1zm21-1h7v7h-7zm1 1v5h5V1zM0 22h7v7H0zm1 1v5h5V23zm10-22h7v3h-3v4h-4zm2 2h3v1h-3zm-2 9h4v2h-4zm11 0h3v1h1v1h-1v2h-3zm1 1h1v1h-1zm-9 3h3v1h-3zm6 0h1v3h-1zm2 1h1v1h-1zm-10 1h2v1h-2zm4 0h1v1h-1zm2 1h2v1h-2zm-6 3h4v1H6zm11-1h1v2h-1zm3 0h3v1h-1v2h-1v-2h-1zm3 1v1h1v-1zm-13 3h3v1h-3zM2 2h3v3H2zm21 0h3v3h-3zM2 24h3v3H2z" />
                          </svg>
                        </div>
                        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)' }}>UPI: reachsainikhil@ybl</span>
                      </div>
                    )}

                    {/* Started state countdown details */}
                    {req.status === 'started' && req.started_at && (
                      <div className="alert-info" style={{ marginTop: '1rem', fontSize: '0.9rem' }}>
                        <strong>Timeline:</strong> Started on {new Date(req.started_at).toLocaleDateString()}. Delivery estimate: {new Date(req.delivery_due_at).toLocaleString()}.
                      </div>
                    )}

                    {/* Timeline visualization */}
                    {req.status !== 'rejected' && (
                      <div className="timeline">
                        {states.map((st, idx) => {
                          let stepClass = '';
                          if (idx < activeIdx || req.status === 'delivered') stepClass = 'completed';
                          else if (idx === activeIdx) stepClass = 'active';
                          
                          return (
                            <div key={st} className={`timeline-step ${stepClass}`}>
                              <div className="timeline-node">{idx + 1}</div>
                              <span className="timeline-label">{labels[st]}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div style={{ borderTop: '1px solid var(--border)', marginTop: '1rem', paddingTop: '0.75rem', fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                      <div>
                        <div><strong>Palettes:</strong> {req.specs.colors}</div>
                        <div><strong>Urgency:</strong> {req.specs.urgency}</div>
                      </div>
                      <div>
                        <div><strong>Screens:</strong> {req.specs.num_pages}</div>
                        <div><strong>Features requested:</strong> {req.specs.features.join(', ') || 'None'}</div>
                      </div>
                    </div>
                  </div>
                );
              })}
              {requests.length === 0 && <p style={{ color: 'var(--text-secondary)', textAlign: 'center' }}>No requested projects found.</p>}
            </div>
          </div>
        )}
      </main>

      {/* TOASTS NOTIFIER */}
      <div style={{ position: 'fixed', bottom: '20px', right: '20px', display: 'flex', flexDirection: 'column', gap: '10px', zIndex: 1000, pointerEvents: 'none' }}>
        {toasts.map(t => (
          <div key={t.id} style={{ pointerEvents: 'auto', backgroundColor: 'var(--text-primary)', color: '#FFFFFF', padding: '0.8rem 1.4rem', borderRadius: '99px', fontSize: '0.85rem', fontWeight: 600, boxShadow: 'var(--shadow-hover)', display: 'flex', alignItems: 'center', gap: '0.5rem', animation: 'slideInRight 0.3s cubic-bezier(0.4, 0, 0.2, 1) forwards' }}>
            <Info size={16} color="var(--accent)" />
            {t.message}
          </div>
        ))}
      </div>

      {/* FOOTER */}
      <footer style={{ borderTop: '1px solid var(--border)', backgroundColor: 'var(--bg-secondary)', padding: '1.5rem 2rem', textAlign: 'center', fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: 'auto' }}>
        <div style={{ maxWidth: '1400px', margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div>
            <strong>ReadyMade Projects</strong> © 2026. Custom Student Portals.
          </div>
          <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap' }}>
            <span><strong>Developer:</strong> Sai Nikhil</span>
            <span><strong>Email:</strong> reachsainikhil@gmail.com</span>
            <span><strong>Phone:</strong> 9381480420</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
