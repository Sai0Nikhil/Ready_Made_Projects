import React, { useState, useEffect, useCallback } from 'react';
import {
  Plus,
  Trash2,
  Eye,
  Briefcase,
  Sparkles,
  CheckCircle
} from 'lucide-react';
import { apiGet, apiPost, apiDelete, unwrapList } from '../lib/api';
import { usePolling } from '../hooks/usePolling';
import Loader from './Loader';
import ConfirmDialog from './ConfirmDialog';

const REQUESTS_POLL_MS = 4000;

export default function AdminDashboard({ onAddNotification }) {
  const [courses, setCourses] = useState([]);
  const [projects, setProjects] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [newCourseTitle, setNewCourseTitle] = useState('');
  const [newCourseDesc, setNewCourseDesc] = useState('');
  const [newCourseDur, setNewCourseDur] = useState('8 weeks');
  const [newCourseTags, setNewCourseTags] = useState('');

  const [newProjTitle, setNewProjTitle] = useState('');
  const [newProjDesc, setNewProjDesc] = useState('');
  const [newProjCat, setNewProjCat] = useState('Web Development');
  const [newProjComp, setNewProjComp] = useState('medium');

  const [verifyingRequestId, setVerifyingRequestId] = useState(null);
  const [agreedPrice, setAgreedPrice] = useState('');

  const [activeRequestDetail, setActiveRequestDetail] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);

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
      console.error('Error fetching admin data:', err);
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

  const handleAddCourse = async (e) => {
    e.preventDefault();
    if (!newCourseTitle || !newCourseDesc) return;

    const payload = {
      title: newCourseTitle,
      description: newCourseDesc,
      duration: newCourseDur,
      tags: newCourseTags.split(',').map(t => t.trim()).filter(Boolean)
    };

    try {
      await apiPost('/courses', payload);
      onAddNotification('Course successfully added and published.');
      setNewCourseTitle('');
      setNewCourseDesc('');
      setNewCourseTags('');
      loadData();
    } catch (err) {
      console.error(err);
      onAddNotification(err.message || 'Failed to add course');
    }
  };

  const handleDeleteCourse = async (courseId) => {
    try {
      await apiDelete(`/courses/${courseId}`);
      onAddNotification('Course deleted successfully.');
      loadData();
    } catch (err) {
      console.error(err);
      onAddNotification(err.message || 'Failed to delete course');
    }
  };

  const handleFloatProject = async (e) => {
    e.preventDefault();
    if (!newProjTitle || !newProjDesc) return;

    const payload = {
      title: newProjTitle,
      description: newProjDesc,
      category: newProjCat,
      base_complexity: newProjComp
    };

    try {
      await apiPost('/projects', payload);
      onAddNotification('Project successfully floated for client options.');
      setNewProjTitle('');
      setNewProjDesc('');
      loadData();
    } catch (err) {
      console.error(err);
      onAddNotification(err.message || 'Failed to float project');
    }
  };

  const handleDeleteProject = async (projId) => {
    try {
      await apiDelete(`/projects/${projId}`);
      onAddNotification('Floated project template removed.');
      loadData();
    } catch (err) {
      console.error(err);
      onAddNotification(err.message || 'Failed to delete project');
    }
  };

  const handleVerifyPayment = async (requestId) => {
    if (agreedPrice && isNaN(agreedPrice)) {
      onAddNotification('Please enter a valid agreed price, or leave it empty.');
      return;
    }

    try {
      const payload = agreedPrice ? { price: parseFloat(agreedPrice) } : {};
      const data = await apiPost(`/requests/${requestId}/verify-payment`, payload);
      onAddNotification(data.message || 'Payment marked as verified.');
      setVerifyingRequestId(null);
      setAgreedPrice('');
      loadData();
    } catch (err) {
      console.error(err);
      onAddNotification(err.message || 'Failed to verify payment');
    }
  };

  const handleStartProject = async (requestId) => {
    try {
      const data = await apiPost(`/requests/${requestId}/start`, {});
      onAddNotification(data.message || 'Project development started. Timeline is live.');
      loadData();
    } catch (err) {
      console.error(err);
      onAddNotification(err.message || 'Failed to start project');
    }
  };

  const handleDeliverProject = async (requestId) => {
    try {
      const data = await apiPost(`/requests/${requestId}/deliver`, {});
      onAddNotification(data.message || 'Project marked as delivered successfully.');
      loadData();
    } catch (err) {
      console.error(err);
      onAddNotification(err.message || 'Failed to mark delivered');
    }
  };

  if (loading) {
    return <Loader message="Loading Admin Control Center..." />;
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
        <h1 style={{ fontSize: '2.2rem', fontWeight: 700, marginBottom: '0.5rem' }}>Admin Control Center</h1>
        <p style={{ color: 'var(--text-secondary)' }}>
          Manage curriculum, float baseline templates, review customer specs, verify payments, and coordinate development cycles.
        </p>
      </div>

      <div className="grid-layout">
        <div className="spacing-y-lg">
          <div className="card">
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Briefcase size={20} color="var(--accent-dark)" /> Customer Requests
            </h3>
            <p className="card-subtitle">
              Review incoming orders, contact customers on WhatsApp to negotiate price and payment, then verify payments manually.
            </p>

            <div className="spacing-y-md" style={{ maxHeight: '600px', overflowY: 'auto' }}>
              {requests.length === 0 ? (
                <p style={{ color: 'var(--text-secondary)', textAlign: 'center', padding: '2rem' }}>No active project requests yet.</p>
              ) : (
                requests.map(req => (
                  <div
                    key={req._id}
                    style={{
                      border: '1px solid var(--border)',
                      padding: '1.25rem',
                      borderRadius: '12px',
                      backgroundColor: 'var(--bg-primary)',
                      borderLeft: req.status === 'requested' && req.payment_status !== 'verified' ? '6px solid var(--warning-dark)' : '1px solid var(--border)'
                    }}
                  >
                    <div className="flex-row-between" style={{ marginBottom: '0.5rem' }}>
                      <div>
                        <h4 style={{ fontWeight: 600, fontSize: '1.05rem' }}>{req.project_title}</h4>
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                          Requested by {req.customer_name} ({req.customer_email})
                        </span>
                      </div>
                      <span className={`badge badge-${req.status}`}>{req.status}</span>
                    </div>

                    <div style={{ display: 'flex', gap: '1.5rem', margin: '0.75rem 0', fontSize: '0.85rem', flexWrap: 'wrap' }}>
                      <span style={{ color: 'var(--text-secondary)' }}>
                        <strong>ML Suggested Price:</strong> ₹{req.ml_estimated_price?.toFixed(2)}
                      </span>
                      {req.agreed_price > 0 && (
                        <span>
                          <strong>Agreed Price:</strong> ₹{req.agreed_price.toFixed(2)}
                        </span>
                      )}
                      <span style={{ color: req.payment_status === 'verified' ? 'var(--success-dark)' : 'var(--warning-dark)' }}>
                        <strong>Payment:</strong> {req.payment_status === 'verified' ? 'verified' : 'not verified'}
                      </span>
                      <span style={{ color: 'var(--text-secondary)' }}>
                        <strong>Created:</strong> {req.created_at ? new Date(req.created_at).toLocaleString() : '—'}
                      </span>
                    </div>

                    <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
                      <button type="button" className="btn btn-secondary" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => setActiveRequestDetail(req)}>
                        <Eye size={14} /> View Specs
                      </button>

                      {['requested', 'approved'].includes(req.status) && req.payment_status !== 'verified' && (
                        <button
                          type="button"
                          className="btn btn-success"
                          style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }}
                          onClick={() => {
                            setVerifyingRequestId(req._id);
                            setAgreedPrice(req.agreed_price ? String(req.agreed_price) : '');
                          }}
                        >
                          <CheckCircle size={14} /> Verify Payment
                        </button>
                      )}

                      {['requested', 'approved'].includes(req.status) && req.payment_status === 'verified' && (
                        <button type="button" className="btn btn-primary" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => handleStartProject(req._id)}>
                          Start Project
                        </button>
                      )}

                      {req.status === 'started' && (
                        <button type="button" className="btn btn-primary" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => handleDeliverProject(req._id)}>
                          Mark Delivered
                        </button>
                      )}
                    </div>

                    {verifyingRequestId === req._id && (
                      <div style={{ marginTop: '1rem', borderTop: '1px solid var(--border)', paddingTop: '1rem' }} className="animate-fade-in">
                        <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.75rem' }}>
                          Confirm only after the customer's manually arranged payment has actually arrived.
                        </p>
                        <div className="form-group" style={{ marginBottom: '0.75rem' }}>
                          <label htmlFor={`agreed-price-${req._id}`} style={{ fontSize: '0.85rem', fontWeight: 600 }}>
                            Agreed Price (₹, optional)
                          </label>
                          <input
                            id={`agreed-price-${req._id}`}
                            type="number"
                            className="form-control"
                            style={{ padding: '0.4rem 0.75rem', fontSize: '0.9rem' }}
                            placeholder="Amount agreed on WhatsApp (INR)"
                            value={agreedPrice}
                            onChange={e => setAgreedPrice(e.target.value)}
                          />
                        </div>
                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                          <button type="button" className="btn btn-success" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => handleVerifyPayment(req._id)}>
                            Confirm Payment Verified
                          </button>
                          <button type="button" className="btn btn-secondary" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => { setVerifyingRequestId(null); setAgreedPrice(''); }}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="card-grid-2">
            <div className="card">
              <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Plus size={20} color="var(--accent-dark)" /> Add New Course
              </h2>
              <p className="card-subtitle">Publish structured learning programs for users.</p>

              <form onSubmit={handleAddCourse} className="spacing-y-md">
                <div className="form-group">
                  <label htmlFor="course-title">Course Title</label>
                  <input id="course-title" type="text" className="form-control" placeholder="e.g. Deep Learning Core" value={newCourseTitle} onChange={e => setNewCourseTitle(e.target.value)} required />
                </div>
                <div className="form-group">
                  <label htmlFor="course-desc">Description</label>
                  <textarea id="course-desc" className="form-control" rows="2" placeholder="Syllabus/Topics covered" value={newCourseDesc} onChange={e => setNewCourseDesc(e.target.value)} required />
                </div>
                <div className="form-grid-2">
                  <div className="form-group">
                    <label htmlFor="course-dur">Duration</label>
                    <input id="course-dur" type="text" className="form-control" value={newCourseDur} onChange={e => setNewCourseDur(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label htmlFor="course-tags">Tags (comma separated)</label>
                    <input id="course-tags" type="text" className="form-control" placeholder="AI, PyTorch" value={newCourseTags} onChange={e => setNewCourseTags(e.target.value)} />
                  </div>
                </div>
                <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Add Course</button>
              </form>
            </div>

            <div className="card">
              <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Plus size={20} color="var(--accent-dark)" /> Float Project Option
              </h2>
              <p className="card-subtitle">Add templates that clients can select and customize.</p>

              <form onSubmit={handleFloatProject} className="spacing-y-md">
                <div className="form-group">
                  <label htmlFor="proj-title">Project Title</label>
                  <input id="proj-title" type="text" className="form-control" placeholder="e.g. Sales Forecast Dashboard" value={newProjTitle} onChange={e => setNewProjTitle(e.target.value)} required />
                </div>
                <div className="form-group">
                  <label htmlFor="proj-desc">Description</label>
                  <textarea id="proj-desc" className="form-control" rows="2" placeholder="Standard details..." value={newProjDesc} onChange={e => setNewProjDesc(e.target.value)} required />
                </div>
                <div className="form-grid-2">
                  <div className="form-group">
                    <label htmlFor="proj-cat">Category</label>
                    <select id="proj-cat" className="form-control" value={newProjCat} onChange={e => setNewProjCat(e.target.value)}>
                      <option value="Web Development">Web Development</option>
                      <option value="Machine Learning">Machine Learning</option>
                      <option value="Mobile App">Mobile App</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label htmlFor="proj-comp">Base Complexity</label>
                    <select id="proj-comp" className="form-control" value={newProjComp} onChange={e => setNewProjComp(e.target.value)}>
                      <option value="low">Low (cheaper baseline)</option>
                      <option value="medium">Medium</option>
                      <option value="high">High (complex pipeline)</option>
                    </select>
                  </div>
                </div>
                <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Float Project</button>
              </form>
            </div>
          </div>
        </div>

        <div className="spacing-y-lg">
          {activeRequestDetail ? (
            <div className="card animate-fade-in" style={{ borderColor: 'var(--accent-dark)' }}>
              <div className="flex-row-between" style={{ marginBottom: '1rem' }}>
                <h3 className="card-title">Request Specifications</h3>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
                  onClick={() => setActiveRequestDetail(null)}
                >
                  Close
                </button>
              </div>

              <div className="spacing-y-md" style={{ fontSize: '0.85rem' }}>
                <div><strong>Request ID:</strong> {activeRequestDetail._id}</div>
                <div><strong>Project Title:</strong> {activeRequestDetail.project_title}</div>
                <div><strong>Customer Name:</strong> {activeRequestDetail.customer_name}</div>
                <div><strong>Customer Email:</strong> {activeRequestDetail.customer_email}</div>
                <div><strong>Status:</strong> <span className={`badge badge-${activeRequestDetail.status}`}>{activeRequestDetail.status}</span></div>
                <div><strong>Created:</strong> {activeRequestDetail.created_at ? new Date(activeRequestDetail.created_at).toLocaleString() : '—'}</div>

                <div style={{ borderTop: '1px solid var(--border)', paddingTop: '0.75rem', marginTop: '0.75rem' }}>
                  <h4 style={{ fontWeight: 600, marginBottom: '0.5rem', fontSize: '0.9rem' }}>Specs Configuration</h4>
                  <div><strong>Colors:</strong> {activeRequestDetail.specs?.colors} ({activeRequestDetail.specs?.color_type})</div>
                  <div><strong>Urgency:</strong> {activeRequestDetail.specs?.urgency}</div>
                  <div><strong>Screens/Pages:</strong> {activeRequestDetail.specs?.num_pages}</div>
                  <div><strong>Features Requested ({activeRequestDetail.specs?.num_features || activeRequestDetail.specs?.features?.length || 0}):</strong></div>
                  <ul style={{ paddingLeft: '1.25rem', marginTop: '0.25rem' }}>
                    {(activeRequestDetail.specs?.features || []).map((f, idx) => (
                      <li key={idx}>{f}</li>
                    ))}
                  </ul>
                  {activeRequestDetail.specs?.custom_requirements && (
                    <div style={{ marginTop: '0.5rem', fontStyle: 'italic', backgroundColor: 'var(--bg-secondary)', padding: '0.5rem', borderRadius: '6px' }}>
                      <strong>Custom Req:</strong> {activeRequestDetail.specs.custom_requirements}
                    </div>
                  )}
                </div>

                <div style={{ borderTop: '1px solid var(--border)', paddingTop: '0.75rem', marginTop: '0.75rem' }}>
                  <div><strong>ML Pricing Prediction:</strong> ₹{activeRequestDetail.ml_estimated_price?.toFixed(2)}</div>
                  {activeRequestDetail.agreed_price > 0 && (
                    <div><strong>Agreed Price:</strong> ₹{activeRequestDetail.agreed_price.toFixed(2)}</div>
                  )}
                  <div>
                    <strong>Payment:</strong>{' '}
                    {activeRequestDetail.payment_status === 'verified'
                      ? `verified${activeRequestDetail.payment_verified_by ? ` by ${activeRequestDetail.payment_verified_by}` : ''}${activeRequestDetail.payment_verified_at ? ` on ${new Date(activeRequestDetail.payment_verified_at).toLocaleString()}` : ''}`
                      : 'not verified'}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '180px', borderStyle: 'dashed', color: 'var(--text-secondary)' }}>
              <Sparkles size={32} style={{ marginBottom: '0.5rem', opacity: 0.6 }} />
              <p style={{ fontSize: '0.85rem' }}>Select "View Specs" on any request to inspect details.</p>
            </div>
          )}

          <div className="card">
            <h3 className="card-title">Curriculum Management</h3>
            <div className="project-list" style={{ maxHeight: '200px', overflowY: 'auto' }}>
              {courses.map(course => (
                <div key={course._id} className="project-item" style={{ padding: '0.75rem 1rem' }}>
                  <div>
                    <h4 style={{ fontWeight: 600, fontSize: '0.9rem' }}>{course.title}</h4>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{course.duration}</span>
                  </div>
                  <button
                    type="button"
                    className="notification-bell"
                    style={{ color: 'var(--error-dark)' }}
                    onClick={() => setConfirmAction({
                      title: 'Delete this course?',
                      message: `"${course.title}" will be permanently removed from the curriculum.`,
                      action: () => handleDeleteCourse(course._id)
                    })}
                    aria-label={`Delete ${course.title}`}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <h3 className="card-title">Floated Templates</h3>
            <div className="project-list" style={{ maxHeight: '200px', overflowY: 'auto' }}>
              {projects.map(proj => (
                <div key={proj._id} className="project-item" style={{ padding: '0.75rem 1rem' }}>
                  <div>
                    <h4 style={{ fontWeight: 600, fontSize: '0.9rem' }}>{proj.title}</h4>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'capitalize' }}>
                      {proj.category} • {proj.base_complexity}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="notification-bell"
                    style={{ color: 'var(--error-dark)' }}
                    onClick={() => setConfirmAction({
                      title: 'Remove this floated project template?',
                      message: `"${proj.title}" will no longer be selectable by clients.`,
                      action: () => handleDeleteProject(proj._id)
                    })}
                    aria-label={`Delete ${proj.title}`}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction?.title}
        message={confirmAction?.message}
        confirmLabel="Delete"
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          const action = confirmAction?.action;
          setConfirmAction(null);
          if (action) await action();
        }}
      />
    </div>
  );
}
