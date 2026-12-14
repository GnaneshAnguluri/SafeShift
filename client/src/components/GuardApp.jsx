import React, { useState } from 'react';
import {
  Shield,
  Navigation,
  CheckCircle,
  AlertTriangle,
  Footprints,
  Volume2,
} from 'lucide-react';

export default function GuardApp({ data, actions, compact = false }) {
  const guards = data.users.filter((u) => u.role === 'guard');
  const [selectedGuardId, setSelectedGuardId] = useState(guards[0]?.id || 'guard-1');
  const guard = guards.find((g) => g.id === selectedGuardId) || guards[0];

  const [notesByAlert, setNotesByAlert] = useState({});
  const [falseAlarmByAlert, setFalseAlarmByAlert] = useState({});

  const activeAlerts = data.alerts.filter(
    (a) => a.status === 'active' || a.status === 'acknowledged'
  );
  const openEscorts = data.escortRequests.filter((e) => e.status !== 'completed');

  const guardBeacon = data.beacons.find((b) => b.beacon_id === guard?.current_beacon_id);

  return (
    <div className={compact ? 'card' : 'phone-frame'} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Header */}
      <div>
        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--teal)', letterSpacing: 0.8 }}>
          SECURITY GUARD APP • RESPONDER
        </div>
        <select
          className="select-input"
          style={{ marginTop: 4, fontWeight: 600 }}
          value={guard.id}
          onChange={(e) => setSelectedGuardId(e.target.value)}
        >
          {guards.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name} ({g.badge})
            </option>
          ))}
        </select>
        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 5 }}>
          Stationed: <strong style={{ color: 'var(--text)' }}>{guardBeacon?.building}, {guardBeacon?.room_name}</strong>
        </div>
      </div>

      {/* Active Alerts */}
      {activeAlerts.length === 0 ? (
        <div className="card-subtle" style={{ textAlign: 'center', padding: '22px 12px' }}>
          <Shield size={28} color="var(--teal)" style={{ marginBottom: 6 }} />
          <div style={{ fontSize: 13, fontWeight: 600 }}>All Clear — Patrolling</div>
          <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
            Waiting for SOS or escort dispatch
          </div>
        </div>
      ) : (
        activeAlerts.map((alert) => {
          const match = alert.nearest_guards?.find((g) => g.guard_id === guard.id) || alert.nearest_guards?.[0];
          const isAcknowledged = alert.status === 'acknowledged';

          return (
            <div
              key={alert.alert_id}
              className={`card-subtle ${!isAcknowledged ? 'pulse-ring' : ''}`}
              style={{
                borderColor: isAcknowledged ? 'var(--teal)' : 'var(--crimson)',
                background: isAcknowledged ? 'rgba(13, 148, 136, 0.12)' : 'rgba(225, 29, 72, 0.14)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: isAcknowledged ? '#5eead4' : '#fda4af', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <AlertTriangle size={14} />
                  {isAcknowledged ? 'ACCEPTED • EN ROUTE' : `SOS ALERT • L${alert.escalation_level}`}
                </span>
                {alert.loud_push && !isAcknowledged && (
                  <span className="badge badge-high">
                    <Volume2 size={11} /> LOUD PUSH
                  </span>
                )}
              </div>

              <div>
                <div style={{ fontSize: 14, fontWeight: 700 }}>{alert.doctor_name}</div>
                <div style={{ fontSize: 12, color: '#fcd34d', fontWeight: 600 }}>
                  {alert.location_label}
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                  Trigger: {alert.trigger_type} • Beacon: <span className="mono">{alert.beacon_id}</span>
                </div>
              </div>

              {/* Indoor Navigation Path */}
              {match && (
                <div style={{ background: '#0b1628', padding: 8, borderRadius: 8, border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--teal)', display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
                    <Navigation size={12} /> INDOOR PATH (ETA ~{match.eta_sec}s)
                  </div>
                  <ol style={{ margin: 0, paddingLeft: 16, fontSize: 11, color: 'var(--text)', lineHeight: 1.5 }}>
                    {match.path.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}

              {!isAcknowledged ? (
                <button
                  className="btn btn-teal"
                  style={{ width: '100%', padding: '10px 12px' }}
                  onClick={() => actions.acknowledgeSOS(alert.alert_id, guard.id)}
                >
                  <CheckCircle size={15} /> ACCEPT &amp; RESPOND NOW
                </button>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                  <input
                    className="text-input"
                    placeholder="Closing notes (e.g., Escorted doctor safely)..."
                    value={notesByAlert[alert.alert_id] || ''}
                    onChange={(e) =>
                      setNotesByAlert((prev) => ({ ...prev, [alert.alert_id]: e.target.value }))
                    }
                  />
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--muted)' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(falseAlarmByAlert[alert.alert_id])}
                      onChange={(e) =>
                        setFalseAlarmByAlert((prev) => ({
                          ...prev,
                          [alert.alert_id]: e.target.checked,
                        }))
                      }
                    />
                    Mark as accidental / false alarm
                  </label>
                  <button
                    className="btn btn-amber"
                    style={{ width: '100%' }}
                    onClick={() =>
                      actions.resolveSOS(alert.alert_id, {
                        notes: notesByAlert[alert.alert_id],
                        is_false_alarm: Boolean(falseAlarmByAlert[alert.alert_id]),
                        actor_name: guard.name,
                      })
                    }
                  >
                    Resolve &amp; Seal SHA-256 Evidence
                  </button>
                </div>
              )}
            </div>
          );
        })
      )}

      {/* Escort Queue */}
      {openEscorts.length > 0 && (
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', marginBottom: 6 }}>
            ESCORT REQUESTS
          </div>
          {openEscorts.map((esc) => (
            <div key={esc.id} className="card-subtle" style={{ marginBottom: 6 }}>
              <div style={{ fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 5 }}>
                <Footprints size={13} color="var(--teal)" /> {esc.doctor_name}
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)', margin: '3px 0 7px' }}>
                {esc.from_label} → {esc.to_label}
              </div>
              {esc.status === 'requested' ? (
                <button
                  className="btn btn-teal"
                  style={{ width: '100%', padding: '6px 10px', fontSize: 12 }}
                  onClick={() =>
                    actions.updateEscort(esc.id, { status: 'accepted', guard_name: guard.name })
                  }
                >
                  Accept Escort
                </button>
              ) : (
                <button
                  className="btn btn-ghost"
                  style={{ width: '100%', padding: '6px 10px', fontSize: 12 }}
                  onClick={() => actions.updateEscort(esc.id, { status: 'completed' })}
                >
                  Mark Escort Completed
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
