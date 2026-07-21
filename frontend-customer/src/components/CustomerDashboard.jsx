import React, { useState, useEffect } from 'react';
import { 
  BookOpen, 
  Layers, 
  Send, 
  Settings, 
  Paintbrush, 
  Clock, 
  CheckCircle, 
  FileText, 
  DollarSign, 
  AlertCircle,
  TrendingUp,
  CreditCard
} from 'lucide-react';

const API_BASE = 'http://localhost:8000/api';

export default function CustomerDashboard({ customerEmail, onAddNotification }) {
  const [courses, setCourses] = useState([]);
  const [projects, setProjects] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);

  // Form Specs State
  const [selectedProject, setSelectedProject] = useState(null);
  const [customTitle, setCustomTitle] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [colors, setColors] = useState('Pale skin color theme');
  const [colorType, setColorType] = useState('standard'); // standard or custom
  const [features, setFeatures] = useState([]);
  const [numPages, setNumPages] = useState(5);
  const [urgency, setUrgency] = useState('standard');
  const [customReqs, setCustomReqs] = useState('');
  
  // Custom features input
  const [featureInput, setFeatureInput] = useState('');

  // Live Price Estimator Preview State (Calculated on server, hidden from customer view)
  const [estimatedPrice, setEstimatedPrice] = useState(0);
  const [isEstimating, setIsEstimating] = useState(false);

  const [negotiatingRequestId, setNegotiatingRequestId] = useState(null);
  const [counterPrice, setCounterPrice] = useState('');
  const [negMessage, setNegMessage] = useState('');

  // Load Data
  const loadData = async () => {
    try {
      const [coursesRes, projectsRes, requestsRes] = await Promise.all([
        fetch(`${API_BASE}/courses`).then(res => res.json()),
        fetch(`${API_BASE}/projects`).then(res => res.json()),
        fetch(`${API_BASE}/requests?email=${customerEmail}`).then(res => res.json())
      ]);
      setCourses(coursesRes);
      setProjects(projectsRes);
      setRequests(requestsRes);
    } catch (err) {
      console.error('Error fetching customer data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const interval = setInterval(() => {
      fetch(`${API_BASE}/requests?email=${customerEmail}`)
        .then(res => res.json())
        .then(data => setRequests(data))
        .catch(err => console.error(err));
    }, 4000);
    return () => clearInterval(interval);
  }, [customerEmail]);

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

  const handleSelectProject = (proj) => {
    setSelectedProject(proj);
    setCustomTitle(proj.title);
    if (proj.category.toLowerCase().includes('web')) {
      setFeatures(['User Authentication', 'Responsive Layout', 'Contact Form']);
    } else if (proj.category.toLowerCase().includes('ml')) {
      setFeatures(['Data Processing Pipeline', 'Model Inference API', 'Performance Analytics']);
    } else {
      setFeatures(['Dashboard UI', 'Data Persistence']);
    }
  };

  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    if (!customerName || !customTitle) {
      alert('Please enter your name and select/enter a project title.');
      return;
    }

    const payload = {
      project_id: selectedProject ? selectedProject._id : null,
      project_title: customTitle,
      customer_name: customerName,
      customer_email: customerEmail,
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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.ok) {
        onAddNotification('Project submitted successfully! The admin has been notified.');
        setSelectedProject(null);
        setCustomTitle('');
        setFeatures([]);
        setCustomReqs('');
        loadData();
      } else {
        alert('Failed to submit: ' + data.detail);
      }
    } catch (err) {
      console.error(err);
      alert('Error submitting request.');
    }
  };

  const handleRespondOffer = async (requestId, action) => {
    try {
      const res = await fetch(`${API_BASE}/requests/${requestId}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action })
      });
      const data = await res.json();
      if (res.ok) {
        onAddNotification(`You ${action === 'accept' ? 'accepted' : 'rejected'} the estimate.`);
        loadData();
      } else {
        alert(data.detail);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleNegotiateOffer = async (requestId) => {
    if (!counterPrice || isNaN(counterPrice)) {
      alert('Please enter a valid counter price.');
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/requests/${requestId}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'negotiate',
          counter_price: parseFloat(counterPrice),
          message: negMessage
        })
      });
      if (res.ok) {
        onAddNotification('Negotiation offer sent to Admin.');
        setNegotiatingRequestId(null);
        setCounterPrice('');
        setNegMessage('');
        loadData();
      } else {
        const data = await res.json();
        alert(data.detail);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const getTimelineSteps = (status) => {
    const states = ['requested', 'offered', 'approved', 'started', 'delivered'];
    const labels = {
      requested: 'Sent',
      offered: 'Priced',
      approved: 'Paid',
      started: 'Building',
      delivered: 'Delivered'
    };
    
    let activeIdx = states.indexOf(status);
    if (status === 'rejected' || status === 'negotiating') activeIdx = 1;

    return states.map((state, idx) => {
      let stepClass = '';
      if (idx < activeIdx || (status === 'delivered')) {
        stepClass = 'completed';
      } else if (idx === activeIdx) {
        stepClass = 'active';
      }
      return { state, label: labels[state], stepClass, num: idx + 1 };
    });
  };

  if (loading) {
    return <div style={{ textAlign: 'center', padding: '3rem' }}>Loading customer workspace...</div>;
  }

  return (
    <div className="animate-fade-in">
      <div style={{ marginBottom: '2.5rem' }}>
        <h1 style={{ fontSize: '2.2rem', fontWeight: 700, marginBottom: '0.5rem' }}>Customer Workspace</h1>
        <p style={{ color: 'var(--text-secondary)' }}>
          Browse courses, floating projects, submit custom requirements, and track development in real-time.
        </p>
      </div>

      <div className="grid-layout">
        {/* Left Column: Form & Listings */}
        <div className="spacing-y-lg">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
            {/* Courses */}
            <div className="card">
              <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <BookOpen size={20} color="var(--accent-dark)" /> Available Courses
              </h2>
              <p className="card-subtitle">Enrolled curriculum and study materials.</p>
              
              <div className="project-list" style={{ maxHeight: '250px', overflowY: 'auto' }}>
                {courses.length === 0 ? (
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>No courses added yet.</p>
                ) : (
                  courses.map(course => (
                    <div key={course._id} style={{ padding: '0.75rem', border: '1px solid var(--border)', borderRadius: '10px', backgroundColor: 'var(--bg-primary)' }}>
                      <h4 style={{ fontWeight: 600, fontSize: '0.95rem' }}>{course.title}</h4>
                      <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0.25rem 0' }}>{course.description}</p>
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.4rem' }}>
                        <span style={{ fontSize: '0.7rem', padding: '0.1rem 0.4rem', backgroundColor: 'var(--border)', borderRadius: '4px' }}>
                          {course.duration}
                        </span>
                        {course.tags && course.tags.map((t, idx) => (
                          <span key={idx} style={{ fontSize: '0.7rem', padding: '0.1rem 0.4rem', backgroundColor: 'var(--accent-light)', color: 'var(--text-primary)', borderRadius: '4px' }}>
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Floated Projects */}
            <div className="card">
              <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Layers size={20} color="var(--accent-dark)" /> Floated Projects
              </h2>
              <p className="card-subtitle">Select a pre-designed outline to customize.</p>
              
              <div className="project-list" style={{ maxHeight: '250px', overflowY: 'auto' }}>
                {projects.length === 0 ? (
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>No projects floated yet.</p>
                ) : (
                  projects.map(proj => (
                    <div 
                      key={proj._id} 
                      onClick={() => handleSelectProject(proj)}
                      className={`project-item ${selectedProject?._id === proj._id ? 'active' : ''}`}
                      style={{ 
                        cursor: 'pointer',
                        padding: '0.75rem', 
                        border: selectedProject?._id === proj._id ? '2px solid var(--accent-dark)' : '1px solid var(--border)', 
                        borderRadius: '10px',
                        backgroundColor: selectedProject?._id === proj._id ? 'var(--accent-light)' : 'var(--bg-card)'
                      }}
                    >
                      <div>
                        <h4 style={{ fontWeight: 600, fontSize: '0.95rem' }}>{proj.title}</h4>
                        <span style={{ fontSize: '0.75rem', textTransform: 'capitalize', color: 'var(--text-secondary)' }}>
                          {proj.category} • Complexity: {proj.base_complexity}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Specifications Form */}
          <div className="card">
            <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Settings size={20} color="var(--accent-dark)" /> Customize & Order Project
            </h2>
            <p className="card-subtitle">Input specifications to request development and generate an ML price estimate.</p>

            <form onSubmit={handleSubmitRequest} className="spacing-y-md">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div className="form-group">
                  <label>Your Name</label>
                  <input 
                    type="text" 
                    className="form-control" 
                    placeholder="Enter your full name" 
                    value={customerName} 
                    onChange={e => setCustomerName(e.target.value)} 
                    required 
                  />
                </div>
                <div className="form-group">
                  <label>Project Title / Custom Idea</label>
                  <input 
                    type="text" 
                    className="form-control" 
                    placeholder="e.g. ML Classifier Dashboard" 
                    value={customTitle} 
                    onChange={e => setCustomTitle(e.target.value)} 
                    required 
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div className="form-group">
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <Paintbrush size={16} /> Color Theme / Specifications
                  </label>
                  <input 
                    type="text" 
                    className="form-control" 
                    value={colors} 
                    onChange={e => setColors(e.target.value)} 
                  />
                  <div style={{ display: 'flex', gap: '1rem', marginTop: '0.5rem' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontWeight: 400, fontSize: '0.8rem', cursor: 'pointer' }}>
                      <input 
                        type="radio" 
                        name="colorType" 
                        value="standard" 
                        checked={colorType === 'standard'} 
                        onChange={() => setColorType('standard')} 
                      /> Standard Styling
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontWeight: 400, fontSize: '0.8rem', cursor: 'pointer' }}>
                      <input 
                        type="radio" 
                        name="colorType" 
                        value="custom" 
                        checked={colorType === 'custom'} 
                        onChange={() => setColorType('custom')} 
                      /> Custom/Premium Styling
                    </label>
                  </div>
                </div>

                <div className="form-group">
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <Clock size={16} /> Urgency Matrix
                  </label>
                  <select className="form-control" value={urgency} onChange={e => setUrgency(e.target.value)}>
                    <option value="standard">Standard Delivery (2-3 days from start)</option>
                    <option value="urgent">Urgent Delivery (+ ₹100.00)</option>
                  </select>
                </div>
              </div>

              {/* Slider for Pages */}
              <div className="estimator-slider-container">
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', fontWeight: 500 }}>
                  <span>Number of Pages / Screens</span>
                  <span style={{ color: 'var(--accent-dark)', fontWeight: 600 }}>{numPages} Pages</span>
                </div>
                <input 
                  type="range" 
                  min="1" 
                  max="15" 
                  className="estimator-slider" 
                  value={numPages} 
                  onChange={e => setNumPages(e.target.value)} 
                />
              </div>

              {/* Features Builder */}
              <div className="form-group">
                <label>Add Specific Features Needed</label>
                <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
                  <input 
                    type="text" 
                    className="form-control" 
                    placeholder="e.g. Stripe Payment integration" 
                    value={featureInput}
                    onChange={e => setFeatureInput(e.target.value)}
                  />
                  <button type="button" className="btn btn-secondary" onClick={handleAddFeature}>Add</button>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {features.map((feat, idx) => (
                    <span 
                      key={idx} 
                      style={{ 
                        display: 'inline-flex', 
                        alignItems: 'center', 
                        gap: '0.25rem', 
                        backgroundColor: 'var(--bg-secondary)', 
                        padding: '0.25rem 0.75rem', 
                        borderRadius: '99px',
                        fontSize: '0.8rem',
                        border: '1px solid var(--border)'
                      }}
                    >
                      {feat}
                      <button 
                        type="button" 
                        onClick={() => handleRemoveFeature(feat)}
                        style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontWeight: 'bold', color: 'var(--text-secondary)' }}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              <div className="form-group">
                <label>Extra Requirements (Notes)</label>
                <textarea 
                  className="form-control" 
                  rows="3" 
                  placeholder="Enter any additional functionality details..."
                  value={customReqs}
                  onChange={e => setCustomReqs(e.target.value)}
                />
              </div>

              <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
                <Send size={16} /> Submit Order Proposal
              </button>
            </form>
          </div>
        </div>

        {/* Right Column: Tracking */}
        <div className="spacing-y-lg">
          {/* Project Requests Tracking & Timelines */}
          <div className="card">
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Clock size={20} color="var(--accent-dark)" /> Order Status & Tracking
            </h3>
            <p className="card-subtitle">Track your submitted requests and complete payments.</p>

            <div className="spacing-y-md" style={{ maxHeight: '600px', overflowY: 'auto', paddingRight: '0.25rem' }}>
              {requests.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '2rem', border: '1px dashed var(--border)', borderRadius: '12px', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                  No active projects requested yet. Create one to begin.
                </div>
              ) : (
                requests.map(req => {
                  const timelineSteps = getTimelineSteps(req.status);
                  
                  return (
                    <div key={req._id} style={{ border: '1px solid var(--border)', padding: '1.25rem', borderRadius: '12px', backgroundColor: 'var(--bg-primary)', position: 'relative' }}>
                      <div className="flex-row-between" style={{ marginBottom: '0.75rem' }}>
                        <h4 style={{ fontWeight: 600, fontSize: '1rem' }}>{req.project_title}</h4>
                        <span className={`badge badge-${req.status}`}>{req.status}</span>
                      </div>
                      
                      {/* Price Offer Block */}
                      {req.status === 'offered' && (
                        <div style={{ margin: '1rem 0', padding: '1rem', backgroundColor: 'var(--warning)', borderRadius: '8px', borderLeft: '4px solid var(--warning-dark)' }}>
                          <p style={{ fontSize: '0.85rem', fontWeight: 600 }}>Proposed Estimate: ₹{req.admin_final_price.toFixed(2)}</p>
                          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '0.25rem 0' }}>
                            The admin reviewed your specs and sent this price. Accept to proceed to payment or negotiate terms.
                          </p>
                          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
                            <button className="btn btn-success" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => handleRespondOffer(req._id, 'accept')}>
                              Accept & Pay
                            </button>
                            <button className="btn btn-secondary" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => setNegotiatingRequestId(req._id)}>
                              Negotiate
                            </button>
                            <button className="btn btn-danger" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => handleRespondOffer(req._id, 'reject')}>
                              Reject
                            </button>
                          </div>

                          {/* Negotiation Counter Form */}
                          {negotiatingRequestId === req._id && (
                            <div style={{ marginTop: '1rem', borderTop: '1px solid var(--border)', paddingTop: '1rem' }}>
                              <div className="form-group" style={{ marginBottom: '0.75rem' }}>
                                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Your Counter Price (₹)</label>
                                <input 
                                  type="number" 
                                  className="form-control" 
                                  style={{ padding: '0.4rem 0.75rem', fontSize: '0.9rem' }}
                                  placeholder="e.g. 500" 
                                  value={counterPrice} 
                                  onChange={e => setCounterPrice(e.target.value)} 
                                />
                              </div>
                              <div className="form-group" style={{ marginBottom: '0.75rem' }}>
                                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Negotiation Message</label>
                                <input 
                                  type="text" 
                                  className="form-control" 
                                  style={{ padding: '0.4rem 0.75rem', fontSize: '0.9rem' }}
                                  placeholder="e.g. My budget is slightly lower, around ₹500" 
                                  value={negMessage} 
                                  onChange={e => setNegMessage(e.target.value)} 
                                />
                              </div>
                              <div style={{ display: 'flex', gap: '0.5rem' }}>
                                <button type="button" className="btn btn-primary" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => handleNegotiateOffer(req._id)}>
                                  Send Counter
                                </button>
                                <button type="button" className="btn btn-secondary" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => { setNegotiatingRequestId(null); setCounterPrice(''); setNegMessage(''); }}>
                                  Cancel
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Negotiating State Block */}
                      {req.status === 'negotiating' && (
                        <div style={{ margin: '1rem 0', padding: '1rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '8px', borderLeft: '4px solid var(--text-secondary)' }}>
                          <p style={{ fontSize: '0.85rem', fontWeight: 600 }}>Negotiation In Progress</p>
                          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '0.25rem 0' }}>
                            Your counter offer of <strong>₹{req.counter_price?.toFixed(2)}</strong> has been sent to the admin.
                          </p>
                          {req.negotiation_message && (
                            <p style={{ fontSize: '0.75rem', fontStyle: 'italic', marginTop: '0.25rem', color: 'var(--text-primary)' }}>
                              "{req.negotiation_message}"
                            </p>
                          )}
                          <span style={{ fontSize: '0.7rem', display: 'block', marginTop: '0.5rem', color: 'var(--text-secondary)' }}>
                            Waiting for admin response...
                          </span>
                        </div>
                      )}

                      {/* Approved (Waiting for Admin Start / Show QR Code) */}
                      {req.status === 'approved' && (
                        <div className="qr-container">
                          <p style={{ fontSize: '0.85rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                            <CreditCard size={16} /> QR Code Payment Display
                          </p>
                          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textAlign: 'center', margin: '0.25rem 0 1rem 0' }}>
                            Scan to pay <strong>₹{req.admin_final_price.toFixed(2)}</strong>. Development will start once the Admin verifies payment.
                          </p>
                          <div className="qr-code-placeholder">
                            <svg width="120" height="120" viewBox="0 0 29 29" style={{ shapeRendering: 'crispEdges' }}>
                              <path fill="black" d="M0 0h7v7H0zm1 1v5h5V1zm21-1h7v7h-7zm1 1v5h5V1zM0 22h7v7H0zm1 1v5h5V23zm10-22h7v3h-3v4h-4zm2 2h3v1h-3zm-2 9h4v2h-4zm11 0h3v1h1v1h-1v2h-3zm1 1h1v1h-1zm-9 3h3v1h-3zm6 0h1v3h-1zm2 1h1v1h-1zm-10 1h2v1h-2zm4 0h1v1h-1zm2 1h2v1h-2zm-6 3h4v1H6zm11-1h1v2h-1zm3 0h3v1h-1v2h-1v-2h-1zm3 1v1h1v-1zm-13 3h3v1h-3zM2 2h3v3H2zm21 0h3v3h-3zM2 24h3v3H2z" />
                            </svg>
                          </div>
                          <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>UPI/Wallet Scan Address: reachsainikhil@ybl</span>
                        </div>
                      )}

                      {/* In Progress Time Details */}
                      {req.status === 'started' && req.delivery_due_at && (
                        <div className="alert-info" style={{ margin: '1rem 0', fontSize: '0.8rem' }}>
                          <strong>Estimated Delivery:</strong> {new Date(req.delivery_due_at).toLocaleString()}
                        </div>
                      )}

                      {/* Delivered State */}
                      {req.status === 'delivered' && (
                        <div style={{ margin: '1rem 0', padding: '0.75rem', backgroundColor: 'var(--success)', borderRadius: '8px', borderLeft: '4px solid var(--success-dark)' }}>
                          <p style={{ fontSize: '0.85rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                            <CheckCircle size={16} color="var(--success-dark)" /> Project Delivered!
                          </p>
                          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                            Check your email/messages for the source code and configuration instructions.
                          </p>
                        </div>
                      )}

                      {/* Visual Timeline */}
                      {req.status !== 'rejected' && (
                        <div className="timeline">
                          {timelineSteps.map(step => (
                            <div key={step.state} className={`timeline-step ${step.stepClass}`}>
                              <div className="timeline-node">{step.num}</div>
                              <div className="timeline-label">{step.label}</div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Request Specs Readout */}
                      <div style={{ borderTop: '1px solid var(--border)', paddingTop: '0.75rem', marginTop: '0.75rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                        <div><strong>Requested:</strong> {new Date(req.created_at).toLocaleDateString()}</div>
                        <div><strong>Specs Colors:</strong> {req.specs.colors}</div>
                        <div><strong>Features:</strong> {req.specs.features.join(', ') || 'None'}</div>
                        {req.specs.custom_requirements && <div><strong>Notes:</strong> {req.specs.custom_requirements}</div>}
                        {req.admin_final_price > 0 && (
                          <div style={{ marginTop: '0.25rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                            Final Price: ₹{req.admin_final_price.toFixed(2)}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
