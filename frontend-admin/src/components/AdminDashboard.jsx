import React, { useState, useEffect } from 'react';
import { 
  Plus, 
  Trash2, 
  Eye, 
  Briefcase, 
  Mail, 
  User, 
  Sparkles,
  TrendingUp,
  AlertTriangle
} from 'lucide-react';

const API_BASE = 'http://localhost:8000/api';

export default function AdminDashboard({ onAddNotification }) {
  // Listings State
  const [courses, setCourses] = useState([]);
  const [projects, setProjects] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);

  // Course Inputs
  const [newCourseTitle, setNewCourseTitle] = useState('');
  const [newCourseDesc, setNewCourseDesc] = useState('');
  const [newCourseDur, setNewCourseDur] = useState('8 weeks');
  const [newCourseTags, setNewCourseTags] = useState('');

  // Project Inputs
  const [newProjTitle, setNewProjTitle] = useState('');
  const [newProjDesc, setNewProjDesc] = useState('');
  const [newProjCat, setNewProjCat] = useState('Web Development');
  const [newProjComp, setNewProjComp] = useState('medium');

  // Admin Price Offers
  const [pricingRequestId, setPricingRequestId] = useState(null);
  const [adminPrice, setAdminPrice] = useState('');

  // Selected Request detail modal
  const [activeRequestDetail, setActiveRequestDetail] = useState(null);

  // Load Data
  const loadData = async () => {
    try {
      const [coursesRes, projectsRes, requestsRes] = await Promise.all([
        fetch(`${API_BASE}/courses`).then(res => res.json()),
        fetch(`${API_BASE}/projects`).then(res => res.json()),
        fetch(`${API_BASE}/requests`).then(res => res.json())
      ]);
      setCourses(coursesRes);
      setProjects(projectsRes);
      setRequests(requestsRes);
    } catch (err) {
      console.error('Error fetching admin data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const interval = setInterval(() => {
      fetch(`${API_BASE}/requests`)
        .then(res => res.json())
        .then(data => setRequests(data))
        .catch(err => console.error(err));
    }, 4000);
    return () => clearInterval(interval);
  }, []);

  // Course operations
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
      const res = await fetch(`${API_BASE}/courses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        onAddNotification('Course successfully added and published.');
        setNewCourseTitle('');
        setNewCourseDesc('');
        setNewCourseTags('');
        loadData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteCourse = async (courseId) => {
    if (!window.confirm('Delete this course?')) return;
    try {
      const res = await fetch(`${API_BASE}/courses/${courseId}`, { method: 'DELETE' });
      if (res.ok) {
        onAddNotification('Course deleted successfully.');
        loadData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Project operations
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
      const res = await fetch(`${API_BASE}/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        onAddNotification('Project successfully floated for client options.');
        setNewProjTitle('');
        setNewProjDesc('');
        loadData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteProject = async (projId) => {
    if (!window.confirm('Remove this floated project template?')) return;
    try {
      const res = await fetch(`${API_BASE}/projects/${projId}`, { method: 'DELETE' });
      if (res.ok) {
        onAddNotification('Floated project template removed.');
        loadData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Pricing Offer Submission
  const handleSendEstimate = async (requestId) => {
    if (!adminPrice || isNaN(adminPrice)) {
      alert('Please enter a valid price.');
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/requests/${requestId}/estimate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ price: parseFloat(adminPrice) })
      });
      if (res.ok) {
        onAddNotification('Final price estimate sent to customer.');
        setPricingRequestId(null);
        setAdminPrice('');
        loadData();
      } else {
        alert('Failed to send estimate.');
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Transition starts development
  const handleStartProject = async (requestId) => {
    try {
      const res = await fetch(`${API_BASE}/requests/${requestId}/start`, { method: 'POST' });
      if (res.ok) {
        onAddNotification('Project development started. Timeline is live.');
        loadData();
      } else {
        const data = await res.json();
        alert(data.detail);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Mark project delivered
  const handleDeliverProject = async (requestId) => {
    try {
      const res = await fetch(`${API_BASE}/requests/${requestId}/deliver`, { method: 'POST' });
      if (res.ok) {
        onAddNotification('Project marked as delivered successfully.');
        loadData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  if (loading) {
    return <div style={{ textAlign: 'center', padding: '3rem' }}>Loading Admin Control Center...</div>;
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
        {/* Left Column: Management Controls */}
        <div className="spacing-y-lg">
          {/* Active Projects & Proposals Grid */}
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
                        <strong>ML Suggested Price:</strong> ₹{req.ml_estimated_price.toFixed(2)}
                      </span>
                      {req.admin_final_price > 0 && (
                        <span>
                          <strong>Admin Price:</strong> ₹{req.admin_final_price.toFixed(2)}
                        </span>
                      )}
                    </div>

                    {/* Negotiation Warning Badge */}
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
                      <button className="btn btn-secondary" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => setActiveRequestDetail(req)}>
                        <Eye size={14} /> View Specs
                      </button>

                      {/* Propose/Re-propose price */}
                      {(req.status === 'requested' || req.status === 'negotiating') && (
                        <button 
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

                      {/* Verify and start project */}
                      {req.status === 'approved' && (
                        <button className="btn btn-success" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => handleStartProject(req._id)}>
                          Verify Payment & Start
                        </button>
                      )}

                      {/* Mark delivered */}
                      {req.status === 'started' && (
                        <button className="btn btn-primary" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => handleDeliverProject(req._id)}>
                          Mark Delivered
                        </button>
                      )}
                    </div>

                    {/* Propose Price Input Sub-form */}
                    {pricingRequestId === req._id && (
                      <div style={{ marginTop: '1rem', borderTop: '1px solid var(--border)', paddingTop: '1rem' }} className="animate-fade-in">
                        <div className="form-group" style={{ marginBottom: '0.75rem' }}>
                          <label style={{ fontSize: '0.85rem', fontWeight: 600 }}>
                            {req.status === 'negotiating' ? 'Revised Price Estimate (₹)' : 'Final Propose Price (₹)'}
                          </label>
                          <input 
                            type="number" 
                            className="form-control" 
                            style={{ padding: '0.4rem 0.75rem', fontSize: '0.9rem' }}
                            placeholder="Enter amount (INR)" 
                            value={adminPrice} 
                            onChange={e => setAdminPrice(e.target.value)} 
                          />
                        </div>
                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                          <button className="btn btn-primary" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => handleSendEstimate(req._id)}>
                            Submit Price
                          </button>
                          <button className="btn btn-secondary" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} onClick={() => { setPricingRequestId(null); setAdminPrice(''); }}>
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

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
            {/* Create course */}
            <div className="card">
              <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Plus size={20} color="var(--accent-dark)" /> Add New Course
              </h2>
              <p className="card-subtitle">Publish structured learning programs for users.</p>

              <form onSubmit={handleAddCourse} className="spacing-y-md">
                <div className="form-group">
                  <label>Course Title</label>
                  <input type="text" className="form-control" placeholder="e.g. Deep Learning Core" value={newCourseTitle} onChange={e => setNewCourseTitle(e.target.value)} required />
                </div>
                <div className="form-group">
                  <label>Description</label>
                  <textarea className="form-control" rows="2" placeholder="Syllabus/Topics covered" value={newCourseDesc} onChange={e => setNewCourseDesc(e.target.value)} required />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div className="form-group">
                    <label>Duration</label>
                    <input type="text" className="form-control" value={newCourseDur} onChange={e => setNewCourseDur(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label>Tags (comma separated)</label>
                    <input type="text" className="form-control" placeholder="AI, PyTorch" value={newCourseTags} onChange={e => setNewCourseTags(e.target.value)} />
                  </div>
                </div>
                <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Add Course</button>
              </form>
            </div>

            {/* Float project template */}
            <div className="card">
              <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Plus size={20} color="var(--accent-dark)" /> Float Project Option
              </h2>
              <p className="card-subtitle">Add templates that clients can select and customize.</p>

              <form onSubmit={handleFloatProject} className="spacing-y-md">
                <div className="form-group">
                  <label>Project Title</label>
                  <input type="text" className="form-control" placeholder="e.g. Sales Forecast Dashboard" value={newProjTitle} onChange={e => setNewProjTitle(e.target.value)} required />
                </div>
                <div className="form-group">
                  <label>Description</label>
                  <textarea className="form-control" rows="2" placeholder="Standard details..." value={newProjDesc} onChange={e => setNewProjDesc(e.target.value)} required />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div className="form-group">
                    <label>Category</label>
                    <select className="form-control" value={newProjCat} onChange={e => setNewProjCat(e.target.value)}>
                      <option value="Web Development">Web Development</option>
                      <option value="Machine Learning">Machine Learning</option>
                      <option value="Mobile App">Mobile App</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Base Complexity</label>
                    <select className="form-control" value={newProjComp} onChange={e => setNewProjComp(e.target.value)}>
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

        {/* Right Column: Details & Listings overview */}
        <div className="spacing-y-lg">
          {/* Specs modal detail card */}
          {activeRequestDetail ? (
            <div className="card animate-fade-in" style={{ borderColor: 'var(--accent-dark)' }}>
              <div className="flex-row-between" style={{ marginBottom: '1rem' }}>
                <h3 className="card-title">Request Specifications</h3>
                <button 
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
                  <div><strong>Colors:</strong> {activeRequestDetail.specs.colors} ({activeRequestDetail.specs.color_type})</div>
                  <div><strong>Urgency:</strong> {activeRequestDetail.specs.urgency}</div>
                  <div><strong>Screens/Pages:</strong> {activeRequestDetail.specs.num_pages}</div>
                  <div><strong>Features Requested ({activeRequestDetail.specs.num_features}):</strong></div>
                  <ul style={{ paddingLeft: '1.25rem', marginTop: '0.25rem' }}>
                    {activeRequestDetail.specs.features.map((f, idx) => (
                      <li key={idx}>{f}</li>
                    ))}
                  </ul>
                  {activeRequestDetail.specs.custom_requirements && (
                    <div style={{ marginTop: '0.5rem', fontStyle: 'italic', backgroundColor: 'var(--bg-secondary)', padding: '0.5rem', borderRadius: '6px' }}>
                      <strong>Custom Req:</strong> {activeRequestDetail.specs.custom_requirements}
                    </div>
                  )}
                </div>

                <div style={{ borderTop: '1px solid var(--border)', paddingTop: '0.75rem', marginTop: '0.75rem' }}>
                  <div><strong>ML Pricing Prediction:</strong> ₹{activeRequestDetail.ml_estimated_price.toFixed(2)}</div>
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

          {/* Published Courses Management List */}
          <div className="card">
            <h3 className="card-title">Curriculum Management</h3>
            <div className="project-list" style={{ maxHeight: '200px', overflowY: 'auto' }}>
              {courses.map(course => (
                <div key={course._id} className="project-item" style={{ padding: '0.75rem 1rem' }}>
                  <div>
                    <h4 style={{ fontWeight: 600, fontSize: '0.9rem' }}>{course.title}</h4>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{course.duration}</span>
                  </div>
                  <button className="notification-bell" style={{ color: 'var(--error-dark)' }} onClick={() => handleDeleteCourse(course._id)}>
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Floated Project Templates List */}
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
                  <button className="notification-bell" style={{ color: 'var(--error-dark)' }} onClick={() => handleDeleteProject(proj._id)}>
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
