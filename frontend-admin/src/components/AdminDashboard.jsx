import React, { useState, useEffect, useCallback } from 'react';
import {
  Plus,
  Trash2,
  Eye,
  Briefcase,
  Sparkles,
  AlertTriangle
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

  const [pricingRequestId, setPricingRequestId] = useState(null);
  const [adminPrice, setAdminPrice] = useState('');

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

  const handleSendEstimate = async (requestId) => {
    if (!adminPrice || isNaN(adminPrice)) {
      onAddNotification('Please enter a valid price.');
      return;
    }

    try {
      await apiPost(`/requests/${requestId}/estimate`, { price: parseFloat(adminPrice) });
      onAddNotification('Final price estimate sent to customer.');
      setPricingRequestId(null);
      setAdminPrice('');
      loadData();
    } catch (err) {
      console.error(err);
      onAddNotification(err.message || 'Failed to send estimate');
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
          Manage curriculum, float baseline templates, review customer specs, bid prices, and coordinate development cycles.
        </p>
      </div>

      <div className="grid-layout">
        <div className="spacing-y-lg">
          <div className="card">
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Briefcase size={20} color="var(--accent-dark)" /> Customer Requests & Estimates
            </h3>
            <p className="card-subtitle">Verify user specifications, review ML pricing recommendations, and submit price offers.</p>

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
                      borderLeft: req.status === 'negotiating' ? '6px solid var(--error-dark)' : '1px solid var(--border)'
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
                      {req.admin_final_price > 0 && (
                        <span>
                          <strong>Admin Price:</strong> ₹{req.admin_final_price.toFixed(2)}
                        </span>
                      )}
                    </div>

                    {req.status === 'negotiating' && (
                      <div style={{ margin: '0.75rem 0', padding: '0.75rem', backgroundColor: 'var(--error)', borderRadius: '8px', borderLeft: '4px solid var(--error-dark)' }}>
                        <p style={{ fontSize: '0.8rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.25rem', color: 'var(--error-dark)' }}>
                          <AlertTriangle size={14} /> Client Counter-Offer Received!
                        </p>
                        <p style={{ fontSize: '0.8rem', marginTop: '0.25rem' }}>
                          Client bid: <strong style={{ fontSize: '0.9rem' }}>₹{req.counter_price?.toFixed(2)}</strong>
                        </p>
                        {req.negotiation_message && (
                          <p style={{ fontSize: '0.75rem', fontStyle: 'italic', color: 'var(--text-primary)', marginTop: '0.25rem' }}>
                            "{req.negotiation_message}"
                          </p>
                        )}
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
                      <button type="button" className="btn btn-secondary" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => setActiveRequestDetail(req)}>
                        <Eye size={14} /> View Specs
                      </button>

                      {(req.status === 'requested' || req.status === 'negotiating') && (
                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }}
                          onClick={() => {
                            setPricingRequestId(req._id);
                            setAdminPrice(req.counter_price ? String(req.counter_price) : String(req.ml_estimated_price));
                          }}
                        >
                          {req.status === 'negotiating' ? 'Respond to Counter' : 'Send Offer'}
                        </button>
                      )}

                      {req.status === 'approved' && (
                        <button type="button" className="btn btn-success" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => handleStartProject(req._id)}>
                          Verify Payment & Start
                        </button>
                      )}

                      {req.status === 'started' && (
                        <button type="button" className="btn btn-primary" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => handleDeliverProject(req._id)}>
                          Mark Delivered
                        </button>
                      )}
                    </div>

                    {pricingRequestId === req._id && (
                      <div style={{ marginTop: '1rem', borderTop: '1px solid var(--border)', paddingTop: '1rem' }} className="animate-fade-in">
                        <div className="form-group" style={{ marginBottom: '0.75rem' }}>
                          <label htmlFor={`admin-price-${req._id}`} style={{ fontSize: '0.85rem', fontWeight: 600 }}>
                            {req.status === 'negotiating' ? 'Revised Price Estimate (₹)' : 'Final Propose Price (₹)'}
                          </label>
                          <input
                            id={`admin-price-${req._id}`}
                            type="number"
                            className="form-control"
                            style={{ padding: '0.4rem 0.75rem', fontSize: '0.9rem' }}
                            placeholder="Enter amount (INR)"
                            value={adminPrice}
                            onChange={e => setAdminPrice(e.target.value)}
                          />
                        </div>
                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                          <button type="button" className="btn btn-primary" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => handleSendEstimate(req._id)}>
                            Submit Price
                          </button>
                          <button type="button" className="btn btn-secondary" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => { setPricingRequestId(null); setAdminPrice(''); }}>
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
                <div><strong>Project Title:</strong> {activeRequestDetail.project_title}</div>
                <div><strong>Customer Name:</strong> {activeRequestDetail.customer_name}</div>
                <div><strong>Customer Email:</strong> {activeRequestDetail.customer_email}</div>
                <div><strong>Status:</strong> <span className={`badge badge-${activeRequestDetail.status}`}>{activeRequestDetail.status}</span></div>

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
                  {activeRequestDetail.status === 'negotiating' && (
                    <div style={{ color: 'var(--error-dark)', fontWeight: 600 }}>
                      <strong>Customer Counter-Bid:</strong> ₹{activeRequestDetail.counter_price?.toFixed(2)}
                    </div>
                  )}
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
