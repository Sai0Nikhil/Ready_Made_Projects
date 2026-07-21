import React, { useState, useEffect } from 'react';
import { 
  Bell, 
  LogOut, 
  Plus, 
  Trash2, 
  Eye, 
  Clock, 
  CheckCircle, 
  AlertTriangle, 
  Play, 
  Info,
  DollarSign,
  TrendingUp,
  Sparkles,
  BookOpen,
  Layers,
  ArrowRight,
  User,
  Settings
} from 'lucide-react';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000/api';

export default function App() {
  // Navigation
  const [currentPage, setCurrentPage] = useState('login'); // login, auth-callback, dashboard, templates, requests
  
  // Auth state
  const [token, setToken] = useState(localStorage.getItem('admin_token') || '');
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  // Login Form States
  const [loginEmail, setLoginEmail] = useState('admin@platform.com');

  // Business Data States
  const [courses, setCourses] = useState([]);
  const [projects, setProjects] = useState([]);
  const [requests, setRequests] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);
  const [toasts, setToasts] = useState([]);

  // Course Inputs
  const [courseTitle, setCourseTitle] = useState('');
  const [courseDesc, setCourseDesc] = useState('');
  const [courseDur, setCourseDur] = useState('10 weeks');
  const [courseTags, setCourseTags] = useState('AI, Python');

  // Project template inputs
  const [projTitle, setProjTitle] = useState('');
  const [projDesc, setProjDesc] = useState('');
  const [projCat, setProjCat] = useState('Machine Learning');
  const [projComp, setProjComp] = useState('medium');

  // Admin evaluation inputs
  const [activeRequestDetail, setActiveRequestDetail] = useState(null);
  const [pricingReqId, setPricingReqId] = useState(null);
  const [adminPrice, setAdminPrice] = useState('');
  const [isEstimating, setIsEstimating] = useState(false);

  // Toast Helper
  const addToast = (message) => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, message }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4000);
  };

  // --- AUTH RUNTIME CHECKS ---
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const callbackToken = params.get('token');
    const callbackRole = params.get('role');
    const callbackEmail = params.get('email');
    const callbackName = params.get('name');

    if (callbackToken) {
      if (callbackRole !== 'admin') {
        alert('Access Denied: Only users with admin privileges can access this portal.');
        window.history.replaceState({}, document.title, window.location.pathname);
        setCurrentPage('login');
        return;
      }
      localStorage.setItem('admin_token', callbackToken);
      setToken(callbackToken);
      window.history.replaceState({}, document.title, window.location.pathname);
      addToast('Google OAuth Admin verification successful!');
      setCurrentPage('dashboard');
    }
  }, [currentPage]);

  const verifySession = async (userToken) => {
    try {
      const res = await fetch(`${API_BASE}/auth/session`, {
        headers: { 'Authorization': `Bearer ${userToken}` }
      });
      if (res.ok) {
        const data = await res.json();
        if (data.role !== 'admin') {
          handleLogout();
          alert('Access Denied: Non-admin users cannot enter the Admin Portal.');
          return;
        }
        setUser(data);
        if (currentPage === 'login') {
          setCurrentPage('dashboard');
        }
      } else {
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
      verifySession(token);
    } else {
      setAuthLoading(false);
    }
  }, [token]);

  const handleLogout = () => {
    localStorage.removeItem('admin_token');
    setToken('');
    setUser(null);
    setCurrentPage('login');
    addToast('Admin session terminated.');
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
          role: 'admin'
        })
      });
      const data = await res.json();
      if (res.ok) {
        localStorage.setItem('admin_token', data.session_token);
        setToken(data.session_token);
        setUser(data);
        addToast('Admin account created!');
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
        if (data.role !== 'admin') {
          alert('Access Denied: Only users with admin privileges can log in here.');
          return;
        }
        localStorage.setItem('admin_token', data.session_token);
        setToken(data.session_token);
        setUser(data);
        addToast(`Admin access granted. Welcome, ${data.name}`);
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
      const res = await fetch(`${API_BASE}/auth/oauth/login?portal=admin`);
      const data = await res.json();
      if (data.use_mock) {
        alert(data.message);
      } else {
        window.location.href = data.url;
      }
    } catch (err) {
      console.error(err);
    }
  };

  // --- DATA FLOW ---
  const loadAdminData = async () => {
    if (!token) return;
    try {
      const headers = { 'Authorization': `Bearer ${token}` };
      const [coursesRes, projectsRes, requestsRes, notifsRes] = await Promise.all([
        fetch(`${API_BASE}/courses`, { headers }).then(r => r.json()),
        fetch(`${API_BASE}/projects`, { headers }).then(r => r.json()),
        fetch(`${API_BASE}/requests`, { headers }).then(r => r.json()),
        fetch(`${API_BASE}/notifications?recipient=admin`, { headers }).then(r => r.json())
      ]);

      if (Array.isArray(coursesRes)) setCourses(coursesRes);
      if (Array.isArray(projectsRes)) setProjects(projectsRes);
      if (Array.isArray(requestsRes)) setRequests(requestsRes);
      if (Array.isArray(notifsRes)) setNotifications(notifsRes);
    } catch (err) {
      console.error('Error fetching admin data:', err);
    }
  };

  useEffect(() => {
    if (token && user) {
      loadAdminData();
      const interval = setInterval(loadAdminData, 5000);
      return () => clearInterval(interval);
    }
  }, [token, user]);

  // --- ADMIN FUNCTIONAL OPERATIONS ---

  const handleAddCourse = async (e) => {
    e.preventDefault();
    if (!courseTitle || !courseDesc) return;
    try {
      const res = await fetch(`${API_BASE}/courses`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          title: courseTitle,
          description: courseDesc,
          duration: courseDur,
          tags: courseTags.split(',').map(t => t.trim()).filter(Boolean)
        })
      });
      if (res.ok) {
        addToast('Curriculum course added successfully.');
        setCourseTitle('');
        setCourseDesc('');
        loadAdminData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteCourse = async (id) => {
    if (!window.confirm('Delete this course?')) return;
    try {
      const res = await fetch(`${API_BASE}/courses/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        addToast('Course deleted.');
        loadAdminData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleFloatProject = async (e) => {
    e.preventDefault();
    if (!projTitle || !projDesc) return;
    try {
      const res = await fetch(`${API_BASE}/projects`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          title: projTitle,
          description: projDesc,
          category: projCat,
          base_complexity: projComp
        })
      });
      if (res.ok) {
        addToast('Project template floated.');
        setProjTitle('');
        setProjDesc('');
        loadAdminData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteProject = async (id) => {
    if (!window.confirm('Remove floated project template?')) return;
    try {
      const res = await fetch(`${API_BASE}/projects/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        addToast('Project template deleted.');
        loadAdminData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // RandomForest Price Predictor Trigger
  const handleGetMLEstimate = async (req) => {
    setIsEstimating(true);
    try {
      const res = await fetch(`${API_BASE}/estimate`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          complexity: req.project_id ? 'medium' : 'high', // Base complexity fallback
          num_features: req.specs.num_features,
          colors: req.specs.color_type,
          num_pages: req.specs.num_pages,
          urgency: req.specs.urgency
        })
      });
      if (res.ok) {
        const data = await res.json();
        setAdminPrice(String(data.estimated_price));
        addToast(`RandomForest Regression estimate computed: ₹${data.estimated_price}`);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsEstimating(false);
    }
  };

  const handleSendEstimateBid = async (requestId) => {
    if (!adminPrice || isNaN(adminPrice)) {
      alert('Please enter a valid estimate price.');
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/requests/${requestId}/estimate`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ price: parseFloat(adminPrice) })
      });
      if (res.ok) {
        addToast('Price proposal sent to customer.');
        setPricingReqId(null);
        setAdminPrice('');
        loadAdminData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleStartDevelopment = async (requestId) => {
    try {
      const res = await fetch(`${API_BASE}/requests/${requestId}/start`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        addToast('Project marked as In Progress. SMTP email sent.');
        loadAdminData();
      } else {
        const data = await res.json();
        alert(data.detail);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeliverProject = async (requestId) => {
    try {
      const res = await fetch(`${API_BASE}/requests/${requestId}/deliver`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        addToast('Project delivered successfully. Code package sent.');
        loadAdminData();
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
        <span style={{ marginTop: '1rem', fontStyle: 'italic', color: '#7A6C67' }}>Verifying admin session...</span>
        <style>{`@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  return (
    <div className="app-container">
      {/* HEADER */}
      <header>
        <div className="logo" style={{ cursor: 'pointer' }} onClick={() => setCurrentPage(token ? 'dashboard' : 'login')}>
          <span>ReadyMade</span> Admin
        </div>

        <div className="flex-row-gap">
          {token && user ? (
            <>
              <button className="tab-btn" onClick={() => setCurrentPage('dashboard')}>Overview</button>
              <button className="tab-btn" onClick={() => setCurrentPage('templates')}>Curriculum</button>
              <button className="tab-btn" onClick={() => setCurrentPage('requests')}>Order Requests</button>

              {/* Notification drop */}
              <div style={{ position: 'relative' }}>
                <button className="notification-bell" onClick={() => setShowNotifDropdown(!showNotifDropdown)}>
                  <Bell size={20} />
                  {unreadNotifs > 0 && <span className="bell-badge" />}
                </button>
                {showNotifDropdown && (
                  <div className="notification-dropdown">
                    <h4 style={{ fontSize: '0.9rem', marginBottom: '0.5rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.4rem' }}>
                      Admin Alerts
                    </h4>
                    {notifications.length === 0 ? (
                      <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>No alerts.</p>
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

              {/* User info */}
              <div className="flex-row-gap" style={{ borderLeft: '1px solid var(--border)', paddingLeft: '1rem' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)' }}>{user.name}</span>
                <button className="notification-bell" style={{ color: 'var(--error-dark)' }} onClick={handleLogout}>
                  <LogOut size={18} />
                </button>
              </div>
            </>
          ) : (
            <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--accent)' }}>Admin Portal Access</span>
          )}
        </div>
      </header>

      {/* MAIN */}
      <main>
        {/* --- PAGE 9: ADMIN LOGIN PAGE --- */}
        {currentPage === 'login' && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '3rem 0' }} className="animate-fade-in-up">
            <div className="card" style={{ width: '100%', maxWidth: '440px' }}>
              <h2 className="card-title" style={{ textAlign: 'center', fontSize: '1.8rem', marginBottom: '0.5rem' }}>Admin Portal login</h2>
              <p className="card-subtitle" style={{ textAlign: 'center' }}>Secure access dashboard for course floats and quotes management.</p>
              
              <div style={{ borderTop: '1px solid var(--border)', padding: '1.5rem 0 0 0', marginTop: '1rem' }}>
                {authMode === 'login' && (
                  <form onSubmit={handleEmailLogin} className="spacing-y-md">
                    <div className="form-group">
                      <label>Admin Email</label>
                      <input 
                        type="email" 
                        className="form-control" 
                        placeholder="admin@platform.com" 
                        value={loginEmail} 
                        onChange={e => setLoginEmail(e.target.value)} 
                        required 
                      />
                    </div>
                    <div className="form-group">
                      <label>Password</label>
                      <input 
                        type="password" 
                        className="form-control" 
                        placeholder="Enter password" 
                        value={loginPassword} 
                        onChange={e => setLoginPassword(e.target.value)} 
                        required 
                      />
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
                      {isSubmitting ? 'Signing in...' : 'Login as Admin'}
                    </button>
                  </form>
                )}

                {authMode === 'forgot' && (
                  <form onSubmit={handleForgotPassword} className="spacing-y-md animate-fade-in">
                    <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
                      Enter your email address and we will send you a 6-digit verification code to reset your password.
                    </p>
                    <div className="form-group">
                      <label>Admin Email</label>
                      <input type="email" className="form-control" value={forgotEmail} onChange={e => setForgotEmail(e.target.value)} placeholder="e.g. admin@domain.com" required />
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

        {/* --- PAGE 11: ADMIN MAIN DASHBOARD --- */}
        {currentPage === 'dashboard' && token && user && (
          <div className="spacing-y-lg animate-fade-in">
            <div className="card" style={{ backgroundColor: 'var(--bg-secondary)', border: 'none' }}>
              <h2 style={{ fontSize: '2rem', marginBottom: '0.25rem' }}>Admin Control Center</h2>
              <p style={{ color: 'var(--text-secondary)' }}>Welcome, {user.name} ({user.email}). All modules operational.</p>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1.5rem' }}>
              <div className="card">
                <TrendingUp size={24} color="var(--accent)" style={{ marginBottom: '0.75rem' }} />
                <h3>{requests.length} Total Requests</h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Incoming project configurations from students.</p>
              </div>
              <div className="card">
                <CheckCircle size={24} color="var(--accent)" style={{ marginBottom: '0.75rem' }} />
                <h3>{requests.filter(r => r.status === 'delivered').length} Deliveries</h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Completed packages successfully delivered.</p>
              </div>
              <div className="card">
                <AlertTriangle size={24} color="var(--accent)" style={{ marginBottom: '0.75rem' }} />
                <h3>{requests.filter(r => r.status === 'negotiating').length} Negotiations</h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Active pricing counter-offers awaiting response.</p>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
              <div className="card" style={{ cursor: 'pointer' }} onClick={() => setCurrentPage('templates')}>
                <Plus size={20} color="var(--accent)" style={{ marginBottom: '0.5rem' }} />
                <h3>Manage Courses & Templates</h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>Float new coursework files, add tags, duration metrics, and set complexity rules.</p>
              </div>
              <div className="card" style={{ cursor: 'pointer' }} onClick={() => setCurrentPage('requests')}>
                <Eye size={20} color="var(--accent)" style={{ marginBottom: '0.5rem' }} />
                <h3>Review Pending Proposals</h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>Open specifications evaluations, execute RandomForest price forecasts, and verify payments.</p>
              </div>
            </div>
          </div>
        )}

        {/* --- PAGE 12: CURRICULUM & FLOATED TEMPLATES MANAGEMENT --- */}
        {currentPage === 'templates' && (
          <div className="spacing-y-lg animate-fade-in">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem' }}>
              
              {/* Course Creator */}
              <div className="card">
                <h3 className="card-title">Curriculum Publisher</h3>
                <p className="card-subtitle">Publish structured coursework study guides.</p>
                <form onSubmit={handleAddCourse} className="spacing-y-md">
                  <div className="form-group">
                    <label>Course Title</label>
                    <input type="text" className="form-control" value={courseTitle} onChange={e => setCourseTitle(e.target.value)} required />
                  </div>
                  <div className="form-group">
                    <label>Description</label>
                    <textarea className="form-control" rows="2" value={courseDesc} onChange={e => setCourseDesc(e.target.value)} required />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div className="form-group">
                      <label>Duration</label>
                      <input type="text" className="form-control" value={courseDur} onChange={e => setCourseDur(e.target.value)} />
                    </div>
                    <div className="form-group">
                      <label>Tags (comma separated)</label>
                      <input type="text" className="form-control" value={courseTags} onChange={e => setCourseTags(e.target.value)} />
                    </div>
                  </div>
                  <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Add Course</button>
                </form>

                <div className="project-list" style={{ marginTop: '2rem', maxHeight: '200px', overflowY: 'auto' }}>
                  {courses.map(c => (
                    <div key={c._id} className="project-item" style={{ padding: '0.5rem 1rem' }}>
                      <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>{c.title}</span>
                      <button className="notification-bell" style={{ color: 'var(--error-dark)' }} onClick={() => handleDeleteCourse(c._id)}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Template Floater */}
              <div className="card">
                <h3 className="card-title">Floated Projects Manager</h3>
                <p className="card-subtitle">Float generic project frameworks for customization.</p>
                <form onSubmit={handleFloatProject} className="spacing-y-md">
                  <div className="form-group">
                    <label>Project Title</label>
                    <input type="text" className="form-control" value={projTitle} onChange={e => setProjTitle(e.target.value)} required />
                  </div>
                  <div className="form-group">
                    <label>Description</label>
                    <textarea className="form-control" rows="2" value={projDesc} onChange={e => setProjDesc(e.target.value)} required />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div className="form-group">
                      <label>Category</label>
                      <select className="form-control" value={projCat} onChange={e => setProjCat(e.target.value)}>
                        <option value="Machine Learning">Machine Learning</option>
                        <option value="Web Development">Web Development</option>
                        <option value="App Design">App Design</option>
                      </select>
                    </div>
                    <div className="form-group">
                      <label>Complexity</label>
                      <select className="form-control" value={projComp} onChange={e => setProjComp(e.target.value)}>
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                      </select>
                    </div>
                  </div>
                  <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Float Project Option</button>
                </form>

                <div className="project-list" style={{ marginTop: '2rem', maxHeight: '200px', overflowY: 'auto' }}>
                  {projects.map(p => (
                    <div key={p._id} className="project-item" style={{ padding: '0.5rem 1rem' }}>
                      <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>{p.title}</span>
                      <button className="notification-bell" style={{ color: 'var(--error-dark)' }} onClick={() => handleDeleteProject(p._id)}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

            </div>
          </div>
        )}

        {/* --- PAGE 13: PROJECT REQUESTS EVALUATION PANEL --- */}
        {currentPage === 'requests' && (
          <div className="spacing-y-lg animate-fade-in">
            <h2 style={{ fontSize: '1.8rem' }}>Order Requests Evaluation Dashboard</h2>
            
            <div className="grid-layout">
              {/* Requests list */}
              <div className="spacing-y-md">
                {requests.map(req => (
                  <div 
                    key={req._id} 
                    className="card"
                    style={{ 
                      cursor: 'pointer',
                      borderLeft: req.status === 'negotiating' ? '6px solid var(--accent)' : '1px solid var(--border)',
                      backgroundColor: activeRequestDetail?._id === req._id ? 'var(--bg-secondary)' : 'var(--bg-card)'
                    }}
                    onClick={() => {
                      setActiveRequestDetail(req);
                      setPricingReqId(null);
                    }}
                  >
                    <div className="flex-row-between">
                      <div>
                        <h4 style={{ fontWeight: 700, fontSize: '1.1rem' }}>{req.project_title}</h4>
                        <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Client: {req.customer_name} ({req.customer_email})</p>
                      </div>
                      <span className={`badge badge-${req.status}`}>{req.status}</span>
                    </div>
                    
                    <div style={{ display: 'flex', gap: '1rem', marginTop: '0.75rem', fontSize: '0.8rem' }}>
                      <span><strong>ML suggested:</strong> ₹{req.ml_estimated_price.toFixed(2)}</span>
                      {req.admin_final_price > 0 && <span><strong>Bid:</strong> ₹{req.admin_final_price.toFixed(2)}</span>}
                      {req.status === 'negotiating' && <span style={{ color: 'var(--error-dark)', fontWeight: 600 }}><strong>Counter offer:</strong> ₹{req.counter_price?.toFixed(2)}</span>}
                    </div>
                  </div>
                ))}
                {requests.length === 0 && <p style={{ color: 'var(--text-secondary)' }}>No active proposals found.</p>}
              </div>

              {/* Detail panel */}
              <div>
                {activeRequestDetail ? (
                  <div className="card animate-fade-in">
                    <h3 className="card-title">Proposal Specs Card</h3>
                    <p className="card-subtitle">Review configuration parameters below:</p>

                    <div className="spacing-y-md" style={{ fontSize: '0.85rem', marginBottom: '1.5rem' }}>
                      <div><strong>Project Name:</strong> {activeRequestDetail.project_title}</div>
                      <div><strong>Client Name:</strong> {activeRequestDetail.customer_name}</div>
                      <div><strong>Email:</strong> {activeRequestDetail.customer_email}</div>
                      <div><strong>Status:</strong> <span className={`badge badge-${activeRequestDetail.status}`}>{activeRequestDetail.status}</span></div>

                      <div style={{ borderTop: '1px solid var(--border)', paddingTop: '0.75rem' }}>
                        <h5 style={{ fontSize: '0.9rem', marginBottom: '0.25rem' }}>Client Customizations:</h5>
                        <div><strong>Colors:</strong> {activeRequestDetail.specs.colors} ({activeRequestDetail.specs.color_type})</div>
                        <div><strong>Screens:</strong> {activeRequestDetail.specs.num_pages}</div>
                        <div><strong>Urgency:</strong> {activeRequestDetail.specs.urgency}</div>
                        <div><strong>Features list ({activeRequestDetail.specs.num_features}):</strong></div>
                        <ul style={{ paddingLeft: '1.25rem', marginTop: '0.25rem' }}>
                          {activeRequestDetail.specs.features.map((f, i) => <li key={i}>{f}</li>)}
                        </ul>
                        {activeRequestDetail.specs.custom_requirements && (
                          <div style={{ fontStyle: 'italic', backgroundColor: 'var(--bg-secondary)', padding: '0.5rem', borderRadius: '6px', marginTop: '0.5rem' }}>
                            <strong>Notes:</strong> {activeRequestDetail.specs.custom_requirements}
                          </div>
                        )}
                      </div>

                      <div style={{ borderTop: '1px solid var(--border)', paddingTop: '0.75rem' }}>
                        <div><strong>ML Predicted Price:</strong> ₹{activeRequestDetail.ml_estimated_price.toFixed(2)}</div>
                        {activeRequestDetail.status === 'negotiating' && (
                          <div style={{ color: 'var(--error-dark)', fontWeight: 600 }}>
                            <strong>Counter bid:</strong> ₹{activeRequestDetail.counter_price?.toFixed(2)}
                            <p style={{ fontWeight: 400, fontStyle: 'italic', marginTop: '0.25rem' }}>"{activeRequestDetail.negotiation_message}"</p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Operational Admin Actions */}
                    <div className="spacing-y-md" style={{ borderTop: '1px solid var(--border)', paddingTop: '1rem' }}>
                      
                      {(activeRequestDetail.status === 'requested' || activeRequestDetail.status === 'negotiating') && (
                        <div className="spacing-y-md">
                          <button 
                            className="btn btn-secondary" 
                            style={{ width: '100%', display: 'flex', gap: '0.5rem', justifyContent: 'center' }} 
                            onClick={() => handleGetMLEstimate(activeRequestDetail)}
                            disabled={isEstimating}
                          >
                            <Sparkles size={16} /> Get ML Estimate (RandomForest)
                          </button>
                          
                          <div className="form-group" style={{ marginBottom: 0 }}>
                            <label>Submit Proposal Bid (₹)</label>
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                              <input type="number" className="form-control" value={adminPrice} onChange={e => setAdminPrice(e.target.value)} placeholder="Price in INR" />
                              <button className="btn btn-primary" onClick={() => handleSendEstimateBid(activeRequestDetail._id)}>
                                Send Offer
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      {activeRequestDetail.status === 'approved' && (
                        <button className="btn btn-success" style={{ width: '100%' }} onClick={() => handleStartDevelopment(activeRequestDetail._id)}>
                          <Play size={16} /> Verify Payment & Start Work
                        </button>
                      )}

                      {activeRequestDetail.status === 'started' && (
                        <button className="btn btn-primary" style={{ width: '100%' }} onClick={() => handleDeliverProject(activeRequestDetail._id)}>
                          <CheckCircle size={16} /> Mark Project Delivered
                        </button>
                      )}
                      
                    </div>
                  </div>
                ) : (
                  <div className="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '200px', borderStyle: 'dashed', color: 'var(--text-secondary)' }}>
                    <Sparkles size={32} style={{ marginBottom: '0.5rem', opacity: 0.5 }} />
                    <p style={{ fontSize: '0.85rem' }}>Select a request proposal from the list to evaluate.</p>
                  </div>
                )}
              </div>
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
            <strong>ReadyMade Projects</strong> © 2026. Admin Control center.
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
