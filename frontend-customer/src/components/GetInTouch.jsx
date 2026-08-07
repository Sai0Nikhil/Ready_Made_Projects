import React from 'react';
import {
  ArrowRight,
  CircleHelp,
  FileText,
  Handshake,
  MessageSquare
} from 'lucide-react';

// LinkedIn brand glyph, inlined because lucide-react no longer ships brand
// icons (same pattern as the inline Google logo on the login page).
function LinkedInIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M20.45 20.45h-3.55v-5.57c0-1.33-.03-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.36V9h3.41v1.56h.05c.47-.9 1.63-1.85 3.36-1.85 3.6 0 4.27 2.37 4.27 5.45v6.29zM5.34 7.43a2.06 2.06 0 1 1 0-4.12 2.06 2.06 0 0 1 0 4.12zM7.12 20.45H3.56V9h3.56v11.45z" />
    </svg>
  );
}

const CONTACT_TOPICS = [
  {
    icon: FileText,
    title: 'Project Requirements',
    text: 'Share your specifications, feature matrix, and deadline — we will scope the build and estimate it with you.'
  },
  {
    icon: MessageSquare,
    title: 'Custom Requests',
    text: 'Need something beyond the listed templates? Describe the idea and we will tell you what is feasible.'
  },
  {
    icon: Handshake,
    title: 'Collaboration',
    text: 'Interested in working with ProjectSpark or have a proposal for us? We are glad to talk it through.'
  },
  {
    icon: CircleHelp,
    title: 'Questions & Support',
    text: 'Anything about an order, a price estimate, or a delivery — ask directly and we will point you the right way.'
  }
];

const TEAM_MEMBERS = [
  {
    name: 'Rushmanth Nalluri',
    initials: 'RN',
    linkedinUrl: 'https://www.linkedin.com/in/rushmanthnalluri/'
  },
  {
    name: 'Sai Nikhil Vukka',
    initials: 'SV',
    linkedinUrl: 'https://www.linkedin.com/in/sai-nikhil-vukka-iitm/'
  }
];

export default function GetInTouch({ onExplore = () => {} }) {
  return (
    <div className="spacing-y-lg animate-fade-in-up" style={{ padding: '3rem 0' }}>
      <section style={{ textAlign: 'center' }}>
        <span style={{ color: 'var(--accent)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', fontSize: '0.9rem' }}>
          Contact ProjectSpark
        </span>
        <h1 style={{ fontSize: '3.2rem', fontWeight: 800, lineHeight: 1.1, color: 'var(--text-primary)', maxWidth: '720px', margin: '0.5rem auto 1.5rem auto' }}>
          Get in Touch
        </h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: '1.15rem', maxWidth: '640px', margin: '0 auto' }}>
          Have a project in mind or a question about how we work? Reach the ProjectSpark team for project
          requirements, custom requests, collaborations, and support — we read every message ourselves.
        </p>
      </section>

      <section className="contact-topics-grid" aria-label="What you can contact us about">
        {CONTACT_TOPICS.map(({ icon: Icon, title, text }) => (
          <div className="card" key={title}>
            <Icon size={28} color="var(--accent)" style={{ marginBottom: '0.75rem' }} aria-hidden="true" />
            <h3 className="card-title" style={{ fontSize: '1.15rem' }}>{title}</h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>{text}</p>
          </div>
        ))}
      </section>

      <section style={{ textAlign: 'center' }}>
        <h2 style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--text-primary)' }}>The People Behind ProjectSpark</h2>
        <p style={{ color: 'var(--text-secondary)', maxWidth: '560px', margin: '0.75rem auto 0' }}>
          No support queue, no ticket system — you talk directly to the people building your project.
        </p>
        <div className="contact-team-grid">
          {TEAM_MEMBERS.map(({ name, initials, linkedinUrl }) => (
            <div className="card contact-person-card" key={name}>
              <span className="contact-avatar" aria-hidden="true">{initials}</span>
              <h3 className="card-title" style={{ marginBottom: '0.25rem' }}>{name}</h3>
              <a
                className="btn btn-secondary contact-linkedin-btn"
                href={linkedinUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Connect with ${name} on LinkedIn (opens in a new tab)`}
              >
                <LinkedInIcon />
                Connect on LinkedIn
              </a>
            </div>
          ))}
        </div>
      </section>

      <section style={{ textAlign: 'center' }}>
        <h2 style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>Ready to start a project?</h2>
        <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>
          Browse vetted templates and get an instant ML-assisted price estimate.
        </p>
        <button type="button" className="btn btn-primary" style={{ margin: '0 auto' }} onClick={onExplore}>
          Explore the Portal <ArrowRight size={18} />
        </button>
      </section>
    </div>
  );
}
