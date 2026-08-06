import React, { useState, useEffect, useCallback } from 'react';
import {
  BookOpen,
  Layers,
  Send,
  Settings,
  Paintbrush,
  Clock,
  CheckCircle,
  CreditCard
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { apiGet, apiPost, unwrapList } from '../lib/api';
import { usePolling } from '../hooks/usePolling';
import Loader from './Loader';

const REQUESTS_POLL_MS = 4000;

// Static payment QR shown for every approved order (no per-order amount embedded).
const UPI_QR_VALUE = 'upi://pay?pa=your-vpa@upi&pn=ReadyMade%20Projects&cu=INR';
const UPI_DISPLAY_ADDRESS = 'your-vpa@upi';

export default function CustomerDashboard({ customerEmail, onAddNotification }) {
  const [courses, setCourses] = useState([]);
  const [projects, setProjects] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [selectedProject, setSelectedProject] = useState(null);
  const [customTitle, setCustomTitle] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [colors, setColors] = useState('Pale skin color theme');
  const [colorType, setColorType] = useState('standard');
  const [features, setFeatures] = useState([]);
  const [numPages, setNumPages] = useState(5);
  const [urgency, setUrgency] = useState('standard');
  const [customReqs, setCustomReqs] = useState('');

  const [featureInput, setFeatureInput] = useState('');

  const [negotiatingRequestId, setNegotiatingRequestId] = useState(null);
  const [counterPrice, setCounterPrice] = useState('');
  const [negMessage, setNegMessage] = useState('');

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const [coursesRes, projectsRes, requestsRes] = await Promise.all([
        apiGet('/courses'),
        apiGet('/projects'),
        apiGet('/requests')
      ]);
      setCourses(unwrapList(coursesRes));
      setProjects(unwrapList(projectsRes));
      setRequests(unwrapList(requestsRes));
    } catch (err) {
      console.error('Error fetching customer data:', err);
      setError(err.message || 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const refreshRequests = useCallback(async () => {
    const res = await apiGet('/requests');
    setRequests(unwrapList(res));
  }, []);

  usePolling(refreshRequests, REQUESTS_POLL_MS);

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
      onAddNotification('Please enter your name and select/enter a project title.');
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
      const data = await apiPost('/requests', payload);
      onAddNotification(data.message || 'Project submitted successfully! The admin has been notified.');
      setSelectedProject(null);
      setCustomTitle('');
      setFeatures([]);
      setCustomReqs('');
      loadData();
    } catch (err) {
      console.error(err);
      onAddNotification(err.message || 'Error submitting request.');
    }
  };

  const handleRespondOffer = async (requestId, action) => {
    try {
      const data = await apiPost(`/requests/${requestId}/respond`, { action });
      onAddNotification(data.message || `You ${action === 'accept' ? 'accepted' : 'rejected'} the estimate.`);
      loadData();
    } catch (err) {
      console.error(err);
      onAddNotification(err.message || 'Failed to respond');
    }
  };

  const handleNegotiateOffer = async (requestId) => {
    if (!counterPrice || isNaN(counterPrice)) {
      onAddNotification('Please enter a valid counter price.');
      return;
    }
    try {
      const data = await apiPost(`/requests/${requestId}/respond`, {
        action: 'negotiate',
        counter_price: parseFloat(counterPrice),
        message: negMessage
      });
      onAddNotification(data.message || 'Negotiation offer sent to Admin.');
      setNegotiatingRequestId(null);
      setCounterPrice('');
      setNegMessage('');
      loadData();
    } catch (err) {
      console.error(err);
      onAddNotification(err.message || 'Failed to negotiate');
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
    return <Loader message="Loading customer workspace..." />;
  }

  if (error) {
    return (
      <div role="alert" style={{ textAlign: 'center', padding: '3rem' }}>
        <p style={{ color: 'var(--error-dark)', fontWeight: 600 }}>{error}</p>
        <button className="btn btn-primary" style={{ marginTop: '1rem' }} onClick={loadData}>Retry</button>
      </div>
    );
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
        <div className="spacing-y-lg">
          <div className="card-grid-2">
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
                    <button
                      type="button"
                      key={proj._id}
                      onClick={() => handleSelectProject(proj)}
                      className={`project-item ${selectedProject?._id === proj._id ? 'active' : ''}`}
                      aria-pressed={selectedProject?._id === proj._id}
                      style={{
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
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="card">
            <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Settings size={20} color="var(--accent-dark)" /> Customize & Order Project
            </h2>
            <p className="card-subtitle">Input specifications to request development and generate an ML price estimate.</p>

            <form onSubmit={handleSubmitRequest} className="spacing-y-md">
              <div className="form-grid-2">
                <div className="form-group">
                  <label htmlFor="cust-name">Your Name</label>
                  <input
                    id="cust-name"
                    type="text"
                    className="form-control"
                    placeholder="Enter your full name"
                    value={customerName}
                    onChange={e => setCustomerName(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="cust-title">Project Title / Custom Idea</label>
                  <input
                    id="cust-title"
                    type="text"
                    className="form-control"
                    placeholder="e.g. ML Classifier Dashboard"
                    value={customTitle}
                    onChange={e => setCustomTitle(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="form-grid-2">
                <div className="form-group">
                  <label htmlFor="color-specs" style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <Paintbrush size={16} /> Color Theme / Specifications
                  </label>
                  <input
                    id="color-specs"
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
                  <label htmlFor="urgency" style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <Clock size={16} /> Urgency Matrix
                  </label>
                  <select id="urgency" className="form-control" value={urgency} onChange={e => setUrgency(e.target.value)}>
                    <option value="standard">Standard Delivery (2-3 days from start)</option>
                    <option value="urgent">Urgent Delivery (+ ₹100.00)</option>
                  </select>
                </div>
              </div>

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
                  aria-label="Number of pages or screens"
                  value={numPages}
                  onChange={e => setNumPages(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label htmlFor="feature-input">Add Specific Features Needed</label>
                <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
                  <input
                    id="feature-input"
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
                        aria-label={`Remove ${feat}`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="custom-reqs">Extra Requirements (Notes)</label>
                <textarea
                  id="custom-reqs"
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

        <div className="spacing-y-lg">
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

                      {req.status === 'offered' && (
                        <div style={{ margin: '1rem 0', padding: '1rem', backgroundColor: 'var(--warning)', borderRadius: '8px', borderLeft: '4px solid var(--warning-dark)' }}>
                          <p style={{ fontSize: '0.85rem', fontWeight: 600 }}>Proposed Estimate: ₹{req.admin_final_price?.toFixed(2)}</p>
                          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '0.25rem 0' }}>
                            The admin reviewed your specs and sent this price. Accept to proceed to payment or negotiate terms.
                          </p>
                          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
                            <button type="button" className="btn btn-success" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => handleRespondOffer(req._id, 'accept')}>
                              Accept & Pay
                            </button>
                            <button type="button" className="btn btn-secondary" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => setNegotiatingRequestId(req._id)}>
                              Negotiate
                            </button>
                            <button type="button" className="btn btn-danger" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => handleRespondOffer(req._id, 'reject')}>
                              Reject
                            </button>
                          </div>

                          {negotiatingRequestId === req._id && (
                            <div style={{ marginTop: '1rem', borderTop: '1px solid var(--border)', paddingTop: '1rem' }}>
                              <div className="form-group" style={{ marginBottom: '0.75rem' }}>
                                <label htmlFor={`counter-price-${req._id}`} style={{ fontSize: '0.8rem', fontWeight: 600 }}>Your Counter Price (₹)</label>
                                <input
                                  id={`counter-price-${req._id}`}
                                  type="number"
                                  className="form-control"
                                  style={{ padding: '0.4rem 0.75rem', fontSize: '0.9rem' }}
                                  placeholder="e.g. 500"
                                  value={counterPrice}
                                  onChange={e => setCounterPrice(e.target.value)}
                                />
                              </div>
                              <div className="form-group" style={{ marginBottom: '0.75rem' }}>
                                <label htmlFor={`neg-message-${req._id}`} style={{ fontSize: '0.8rem', fontWeight: 600 }}>Negotiation Message</label>
                                <input
                                  id={`neg-message-${req._id}`}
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

                      {req.status === 'approved' && (
                        <div className="qr-container">
                          <p style={{ fontSize: '0.85rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                            <CreditCard size={16} /> QR Code Payment Display
                          </p>
                          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textAlign: 'center', margin: '0.25rem 0 1rem 0' }}>
                            Scan to pay <strong>₹{req.admin_final_price?.toFixed(2)}</strong>. Development will start once the Admin verifies payment.
                          </p>
                          <div className="qr-code-placeholder" style={{ backgroundColor: 'white', padding: '10px', borderRadius: '8px' }}>
                            <QRCodeSVG
                              value={UPI_QR_VALUE}
                              size={140}
                              level={"H"}
                              title="UPI payment QR code"
                            />
                          </div>
                          <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>UPI/Wallet Scan Address: {UPI_DISPLAY_ADDRESS}</span>
                        </div>
                      )}

                      {req.status === 'started' && req.delivery_due_at && (
                        <div className="alert-info" style={{ margin: '1rem 0', fontSize: '0.8rem' }}>
                          <strong>Estimated Delivery:</strong> {new Date(req.delivery_due_at).toLocaleString()}
                        </div>
                      )}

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

                      {req.status !== 'rejected' && (
                        <div className="timeline" role="list" aria-label="Order progress">
                          {timelineSteps.map(step => (
                            <div
                              key={step.state}
                              className={`timeline-step ${step.stepClass}`}
                              role="listitem"
                              aria-current={step.stepClass === 'active' ? 'step' : undefined}
                            >
                              <div className="timeline-node" aria-hidden="true">{step.num}</div>
                              <div className="timeline-label">{step.label}</div>
                            </div>
                          ))}
                        </div>
                      )}

                      <div style={{ borderTop: '1px solid var(--border)', paddingTop: '0.75rem', marginTop: '0.75rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                        <div><strong>Requested:</strong> {new Date(req.created_at).toLocaleDateString()}</div>
                        <div><strong>Specs Colors:</strong> {req.specs?.colors}</div>
                        <div><strong>Features:</strong> {req.specs?.features?.join(', ') || 'None'}</div>
                        {req.specs?.custom_requirements && <div><strong>Notes:</strong> {req.specs.custom_requirements}</div>}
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
