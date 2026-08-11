import React, { useState, useEffect, useCallback } from 'react';
import {
  BookOpen,
  Layers,
  Send,
  Settings,
  Paintbrush,
  Clock,
  CheckCircle,
  MessageCircle
} from 'lucide-react';
import { apiGet, apiPost, unwrapList } from '../lib/api';
import { buildWhatsAppOrderMessage, buildWhatsAppUrl } from '../lib/whatsapp';
import { usePolling } from '../hooks/usePolling';
import Loader from './Loader';

const REQUESTS_POLL_MS = 4000;

export default function CustomerDashboard({ customerEmail, onAddNotification }) {
  const [courses, setCourses] = useState([]);
  const [projects, setProjects] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [selectedProject, setSelectedProject] = useState(null);
  const [selectedCourse, setSelectedCourse] = useState(null);
  const [customTitle, setCustomTitle] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [colors, setColors] = useState('Pale skin color theme');
  const [colorType, setColorType] = useState('standard');
  const [features, setFeatures] = useState([]);
  const [numPages, setNumPages] = useState(5);
  const [urgency, setUrgency] = useState('standard');
  const [customReqs, setCustomReqs] = useState('');

  const [featureInput, setFeatureInput] = useState('');

  const [isPlacingOrder, setIsPlacingOrder] = useState(false);
  const [lastOrder, setLastOrder] = useState(null);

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

  const handleSelectCourse = (course) => {
    setSelectedCourse(course);
    // A different course invalidates the previously picked template.
    setSelectedProject(null);
    setCustomTitle('');
    setFeatures([]);
  };

  // Projects from the admin Excel upload are grouped under a course; the
  // dropdown below only offers the ones matching the selected course.
  const courseProjects = selectedCourse
    ? projects.filter(
        p => (p.course || '').trim().toLowerCase() === (selectedCourse.title || '').trim().toLowerCase()
      )
    : [];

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

  const handlePlaceOrder = async (e) => {
    e.preventDefault();
    if (isPlacingOrder) return;
    if (!customerName || !customTitle) {
      onAddNotification('Please add your name and a project title.');
      return;
    }

    const specs = {
      colors: colors,
      color_type: colorType,
      features: features,
      num_features: features.length,
      num_pages: parseInt(numPages),
      urgency: urgency,
      custom_requirements: customReqs
    };
    const payload = {
      project_id: selectedProject ? selectedProject._id : null,
      project_title: customTitle,
      customer_name: customerName,
      customer_email: customerEmail,
      specs
    };

    setIsPlacingOrder(true);
    try {
      // The order must exist in the database before any WhatsApp redirect,
      // so no conversation can start for an order that was never recorded.
      const data = await apiPost('/requests', payload);
      const orderId = data.id || data.data?.id;
      const message = buildWhatsAppOrderMessage({
        orderId,
        projectTitle: customTitle,
        customerName,
        customerEmail,
        specs
      });
      const whatsappUrl = buildWhatsAppUrl(message);

      onAddNotification(data.message || 'Request created successfully.');
      setLastOrder({ orderId, whatsappUrl, projectTitle: customTitle });
      if (whatsappUrl) {
        window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
      } else {
        onAddNotification('Order saved, but WhatsApp contact is not configured yet. Please try again later.');
      }
      setSelectedProject(null);
      setCustomTitle('');
      setFeatures([]);
      setCustomReqs('');
      loadData();
    } catch (err) {
      console.error(err);
      onAddNotification(err.message || 'Error submitting request. WhatsApp was not opened.');
    } finally {
      setIsPlacingOrder(false);
    }
  };

  const getTimelineSteps = (req) => {
    const steps = [
      { key: 'requested', label: 'Sent' },
      { key: 'payment', label: 'Payment Verified' },
      { key: 'started', label: 'Building' },
      { key: 'delivered', label: 'Delivered' }
    ];

    let activeIdx = 0;
    if (req.status === 'delivered') {
      activeIdx = 3;
    } else if (req.status === 'started') {
      activeIdx = 2;
    } else if (req.payment_status === 'verified') {
      activeIdx = 1;
    }

    return steps.map((step, idx) => {
      let stepClass = '';
      if (idx < activeIdx || req.status === 'delivered') {
        stepClass = 'completed';
      } else if (idx === activeIdx) {
        stepClass = 'active';
      }
      return { ...step, stepClass, num: idx + 1 };
    });
  };

  if (loading) {
    return <Loader message="Loading your workspace..." />;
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
        <h1 style={{ fontSize: '2.2rem', fontWeight: 700, marginBottom: '0.5rem' }}>My Projects</h1>
        <p style={{ color: 'var(--text-secondary)' }}>
          Select a course, pick a project template, and follow your order from first message to final delivery.
        </p>
      </div>

      <div className="grid-layout">
        <div className="spacing-y-lg">
          <div className="card-grid-2">
            <div className="card">
              <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <BookOpen size={20} color="var(--accent-dark)" /> Available Courses
              </h2>
              <p className="card-subtitle">Select a course to see the projects available under it.</p>

              <div className="project-list" style={{ maxHeight: '250px', overflowY: 'auto' }}>
                {courses.length === 0 ? (
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>No courses listed yet — check back soon.</p>
                ) : (
                  courses.map(course => (
                    <button
                      type="button"
                      key={course._id}
                      onClick={() => handleSelectCourse(course)}
                      className={`project-item ${selectedCourse?._id === course._id ? 'active' : ''}`}
                      aria-pressed={selectedCourse?._id === course._id}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        padding: '0.75rem',
                        border: selectedCourse?._id === course._id ? '2px solid var(--accent-dark)' : '1px solid var(--border)',
                        borderRadius: '10px',
                        backgroundColor: selectedCourse?._id === course._id ? 'var(--accent-light)' : 'var(--bg-primary)'
                      }}
                    >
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
                    </button>
                  ))
                )}
              </div>
            </div>

            <div className="card">
              <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Layers size={20} color="var(--accent-dark)" /> Project Templates
              </h2>
              <p className="card-subtitle">Pick a course above, then choose a project from the list.</p>

              {!selectedCourse ? (
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', padding: '0.75rem 0' }}>
                  Select a course above to see the projects available under it.
                </p>
              ) : (
                <div className="spacing-y-sm">
                  <div className="form-group">
                    <label htmlFor="project-dropdown">Projects under {selectedCourse.title}</label>
                    <select
                      id="project-dropdown"
                      className="form-control"
                      aria-label="Choose a project"
                      value={selectedProject?._id || ''}
                      onChange={(e) => {
                        const id = e.target.value;
                        if (!id) {
                          setSelectedProject(null);
                          setCustomTitle('');
                          return;
                        }
                        const proj = courseProjects.find(p => p._id === id);
                        if (proj) handleSelectProject(proj);
                      }}
                    >
                      <option value="">Choose a project…</option>
                      {courseProjects.map(proj => (
                        <option key={proj._id} value={proj._id}>{proj.title}</option>
                      ))}
                    </select>
                  </div>
                  {courseProjects.length === 0 ? (
                    <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                      No projects uploaded for this course yet — check back soon.
                    </p>
                  ) : (
                    <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                      {courseProjects.length} project(s) available under {selectedCourse.title}.
                    </p>
                  )}
                  {selectedProject && (
                    <div style={{ padding: '0.75rem', border: '1px solid var(--border)', borderRadius: '10px', backgroundColor: 'var(--bg-card)' }}>
                      <h4 style={{ fontWeight: 600, fontSize: '0.9rem' }}>{selectedProject.title}</h4>
                      <span style={{ fontSize: '0.75rem', textTransform: 'capitalize', color: 'var(--text-secondary)' }}>
                        {selectedProject.category} • Complexity: {selectedProject.base_complexity}
                      </span>
                      <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0.35rem 0 0' }}>
                        {selectedProject.description}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="card">
            <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Settings size={20} color="var(--accent-dark)" /> Request Your Project
            </h2>
            <p className="card-subtitle">Tell us what you need and send your request — we will agree on price, payment, and delivery with you on WhatsApp.</p>

            <form onSubmit={handlePlaceOrder} className="spacing-y-md">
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
                    <Clock size={16} /> Delivery Speed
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
                <label htmlFor="feature-input">Features You Need</label>
                <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
                  <input
                    id="feature-input"
                    type="text"
                    className="form-control"
                    placeholder="e.g. Admin dashboard with analytics"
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
                <label htmlFor="custom-reqs">Additional Notes (Optional)</label>
                <textarea
                  id="custom-reqs"
                  className="form-control"
                  rows="3"
                  placeholder="Deadlines, references, examples — anything else we should know..."
                  value={customReqs}
                  onChange={e => setCustomReqs(e.target.value)}
                />
              </div>

              <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={isPlacingOrder}>
                <Send size={16} /> {isPlacingOrder ? 'Placing Order...' : 'Place Order & Continue to WhatsApp'}
              </button>
            </form>

            {lastOrder && (
              <div className="alert-info" style={{ marginTop: '1rem', fontSize: '0.85rem' }}>
                <p style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                  <CheckCircle size={16} /> Request created successfully.
                </p>
                <p style={{ margin: '0.25rem 0' }}>Request ID: <strong>{lastOrder.orderId}</strong></p>
                <p style={{ margin: '0.25rem 0 0.75rem 0' }}>
                  Continue to WhatsApp to discuss pricing, payment, and delivery.
                </p>
                {lastOrder.whatsappUrl && (
                  <a
                    className="btn btn-success"
                    style={{ padding: '0.4rem 1rem', fontSize: '0.8rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                    href={lastOrder.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MessageCircle size={14} /> Open WhatsApp
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="spacing-y-lg">
          <div className="card">
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Clock size={20} color="var(--accent-dark)" /> Track Your Orders
            </h3>
            <p className="card-subtitle">Follow every request from first message to final delivery. Pricing and payment are agreed with the team on WhatsApp.</p>

            <div className="spacing-y-md" style={{ maxHeight: '600px', overflowY: 'auto', paddingRight: '0.25rem' }}>
              {requests.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '2rem', border: '1px dashed var(--border)', borderRadius: '12px', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                  No orders yet — pick a template and send your first request.
                </div>
              ) : (
                requests.map(req => {
                  const timelineSteps = getTimelineSteps(req);

                  return (
                    <div key={req._id} style={{ border: '1px solid var(--border)', padding: '1.25rem', borderRadius: '12px', backgroundColor: 'var(--bg-primary)', position: 'relative' }}>
                      <div className="flex-row-between" style={{ marginBottom: '0.75rem' }}>
                        <h4 style={{ fontWeight: 600, fontSize: '1rem' }}>{req.project_title}</h4>
                        <span className={`badge badge-${req.status}`}>{req.status}</span>
                      </div>

                      {req.status === 'requested' && req.payment_status !== 'verified' && (
                        <div className="alert-info" style={{ margin: '1rem 0', fontSize: '0.8rem' }}>
                          We will confirm the price and payment details with you on WhatsApp. Payment status: <strong>awaiting verification</strong>.
                        </div>
                      )}

                      {req.status === 'requested' && req.payment_status === 'verified' && (
                        <div style={{ margin: '1rem 0', padding: '0.75rem', backgroundColor: 'var(--success)', borderRadius: '8px', borderLeft: '4px solid var(--success-dark)' }}>
                          <p style={{ fontSize: '0.85rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                            <CheckCircle size={16} color="var(--success-dark)" /> Payment verified
                          </p>
                          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                            The team has confirmed your payment and will start development shortly.
                          </p>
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

                      <div className="timeline" role="list" aria-label="Order progress">
                        {timelineSteps.map(step => (
                          <div
                            key={step.key}
                            className={`timeline-step ${step.stepClass}`}
                            role="listitem"
                            aria-current={step.stepClass === 'active' ? 'step' : undefined}
                          >
                            <div className="timeline-node" aria-hidden="true">{step.num}</div>
                            <div className="timeline-label">{step.label}</div>
                          </div>
                        ))}
                      </div>

                      <div style={{ borderTop: '1px solid var(--border)', paddingTop: '0.75rem', marginTop: '0.75rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                        <div><strong>Requested:</strong> {new Date(req.created_at).toLocaleDateString()}</div>
                        <div><strong>Colors:</strong> {req.specs?.colors}</div>
                        <div><strong>Features:</strong> {req.specs?.features?.join(', ') || 'None'}</div>
                        {req.specs?.custom_requirements && <div><strong>Notes:</strong> {req.specs.custom_requirements}</div>}
                        {req.agreed_price > 0 && (
                          <div style={{ marginTop: '0.25rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                            Agreed Price: ₹{req.agreed_price.toFixed(2)}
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
