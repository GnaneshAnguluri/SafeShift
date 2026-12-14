import React, { useState } from 'react';
import { LayoutGrid, Stethoscope, Shield, Monitor } from 'lucide-react';
import { useSafeShift } from './api';
import DoctorApp from './components/DoctorApp';
import GuardApp from './components/GuardApp';
import AdminDashboard from './components/AdminDashboard';

export default function App() {
  const { data, escalationMode, timings, connected, actions } = useSafeShift();
  const [view, setView] = useState('demo'); // 'demo' | 'doctor' | 'guard' | 'admin'

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">S</div>
          <div>
            <div style={{ fontSize: 16, fontWeight: 800, letterSpacing: 0.2 }}>SafeShift</div>
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>
              Hospital-Integrated Safety Layer for Women Doctors
            </div>
          </div>
        </div>

        <nav className="nav-tabs">
          <button
            className={`nav-tab ${view === 'demo' ? 'active' : ''}`}
            onClick={() => setView('demo')}
          >
            <LayoutGrid size={14} /> Live Demo (3-in-1)
          </button>
          <button
            className={`nav-tab ${view === 'doctor' ? 'active' : ''}`}
            onClick={() => setView('doctor')}
          >
            <Stethoscope size={14} /> Doctor App
          </button>
          <button
            className={`nav-tab ${view === 'guard' ? 'active' : ''}`}
            onClick={() => setView('guard')}
          >
            <Shield size={14} /> Guard App
          </button>
          <button
            className={`nav-tab ${view === 'admin' ? 'active' : ''}`}
            onClick={() => setView('admin')}
          >
            <Monitor size={14} /> Admin Dashboard
          </button>
        </nav>

        <div className="status-pill">
          <span className={`dot ${connected ? 'online' : 'offline'}`} />
          {connected ? 'WebSocket Live' : 'Connecting...'}
        </div>
      </header>

      <main className="main-container">
        {!data ? (
          <div className="card" style={{ textAlign: 'center', padding: 40, color: 'var(--muted)' }}>
            Connecting to SafeShift backend on <span className="mono">localhost:4000</span>...
          </div>
        ) : view === 'demo' ? (
          <div className="demo-grid">
            <DoctorApp data={data} actions={actions} compact />
            <GuardApp data={data} actions={actions} compact />
            <AdminDashboard
              data={data}
              escalationMode={escalationMode}
              timings={timings}
              actions={actions}
              compact
            />
          </div>
        ) : view === 'doctor' ? (
          <DoctorApp data={data} actions={actions} />
        ) : view === 'guard' ? (
          <GuardApp data={data} actions={actions} />
        ) : (
          <AdminDashboard
            data={data}
            escalationMode={escalationMode}
            timings={timings}
            actions={actions}
          />
        )}
      </main>
    </div>
  );
}
