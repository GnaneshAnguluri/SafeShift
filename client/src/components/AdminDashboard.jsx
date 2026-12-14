import React, { useState, useEffect } from 'react';
import {
  Activity,
  BarChart3,
  ShieldCheck,
  Map,
  RotateCcw,
  Lock,
  AlertOctagon,
  Eye,
  Zap,
} from 'lucide-react';
import FloorPlanSVG from './FloorPlanSVG';

export default function AdminDashboard({
  data,
  escalationMode,
  timings,
  actions,
  compact = false,
}) {
  const [subTab, setSubTab] = useState('live'); // 'live' | 'heatmap' | 'vault'
  const [showHeatmapOverlay, setShowHeatmapOverlay] = useState(false);
  const [evidenceData, setEvidenceData] = useState(null);
  const [inspectedBlock, setInspectedBlock] = useState(null);

  useEffect(() => {
    if (subTab === 'vault') {
      actions.fetchEvidence().then(setEvidenceData).catch(console.error);
    }
  }, [subTab, data.evidenceSummary.totalBlocks]);

  const activeAlerts = data.alerts.filter(
    (a) => a.status === 'active' || a.status === 'acknowledged'
  );

  async function handleInspect(index) {
    const res = await actions.inspectEvidence(index, 'Dr. Kavita Rao (ICC Chair)');
    setInspectedBlock(res);
    const refreshed = await actions.fetchEvidence();
    setEvidenceData(refreshed);
  }

  async function handleSimulateTamper(index) {
    await actions.simulateTamper(index);
    const refreshed = await actions.fetchEvidence();
    setEvidenceData(refreshed);
  }

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Admin Header + Controls */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--teal)', letterSpacing: 0.8 }}>
            ADMIN &amp; CONTROL ROOM DASHBOARD
          </div>
          <div style={{ fontSize: 16, fontWeight: 800 }}>
            Hospital Safety Command Center
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div
            style={{
              display: 'inline-flex',
              background: '#0b1628',
              border: '1px solid var(--border)',
              borderRadius: 8,
              padding: 3,
              fontSize: 11,
            }}
          >
            <button
              className={`nav-tab ${escalationMode === 'fast' ? 'active' : ''}`}
              style={{ padding: '4px 9px', fontSize: 11 }}
              onClick={() => actions.setMode('fast')}
              title="5s -> 12s -> 20s for live demo"
            >
              <Zap size={12} /> Demo Fast ({timings.level2 / 1000}s/{timings.level3 / 1000}s/{timings.level4 / 1000}s)
            </button>
            <button
              className={`nav-tab ${escalationMode === 'standard' ? 'active' : ''}`}
              style={{ padding: '4px 9px', fontSize: 11 }}
              onClick={() => actions.setMode('standard')}
              title="30s -> 90s -> 120s hospital policy"
            >
              Hospital (30s/90s/120s)
            </button>
          </div>

          <button
            className="btn btn-ghost"
            style={{ padding: '6px 10px', fontSize: 12 }}
            onClick={() => {
              setInspectedBlock(null);
              actions.resetDemo();
            }}
          >
            <RotateCcw size={13} /> Reset Demo
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      {!compact && (
        <div className="kpi-grid">
          <div className="card-subtle">
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>Median Alert-to-Ack</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--teal)' }}>
              {data.metrics.medianAckSec}s
            </div>
            <div style={{ fontSize: 10, color: 'var(--muted)' }}>Target: &lt; 30s</div>
          </div>
          <div className="card-subtle">
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>Avg Guard Arrival</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: '#6ee7b7' }}>
              {data.metrics.avgArrivalSec}s
            </div>
            <div style={{ fontSize: 10, color: 'var(--muted)' }}>Target: &lt; 3 min</div>
          </div>
          <div className="card-subtle">
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>False Alarm Rate</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: '#fcd34d' }}>
              {data.metrics.falseAlarmRatePct}%
            </div>
            <div style={{ fontSize: 10, color: 'var(--muted)' }}>Cancel window active</div>
          </div>
          <div className="card-subtle">
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>SHA-256 Vault Integrity</div>
            <div
              style={{
                fontSize: 15,
                fontWeight: 800,
                color: data.evidenceSummary.verification.valid ? '#6ee7b7' : '#fda4af',
                marginTop: 4,
              }}
            >
              {data.evidenceSummary.verification.valid ? 'VERIFIED ✓' : 'TAMPER DETECTED!'}
            </div>
            <div style={{ fontSize: 10, color: 'var(--muted)' }}>
              {data.evidenceSummary.totalBlocks} sealed blocks
            </div>
          </div>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="nav-tabs" style={{ width: 'fit-content' }}>
        <button
          className={`nav-tab ${subTab === 'live' ? 'active' : ''}`}
          onClick={() => setSubTab('live')}
        >
          <Map size={14} /> Live Map &amp; Escalation
        </button>
        <button
          className={`nav-tab ${subTab === 'heatmap' ? 'active' : ''}`}
          onClick={() => setSubTab('heatmap')}
        >
          <BarChart3 size={14} /> Risk Heatmap &amp; Analytics
        </button>
        <button
          className={`nav-tab ${subTab === 'vault' ? 'active' : ''}`}
          onClick={() => setSubTab('vault')}
        >
          <ShieldCheck size={14} /> Evidence Vault (SHA-256)
        </button>
      </div>

      {/* TAB 1: Live Map & Escalation */}
      {subTab === 'live' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>
              INDOOR BLE FLOOR PLAN ({activeAlerts.length} active alert{activeAlerts.length !== 1 ? 's' : ''})
            </span>
            <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={showHeatmapOverlay}
                onChange={(e) => setShowHeatmapOverlay(e.target.checked)}
              />
              Overlay Risk Heatmap
            </label>
          </div>

          <FloorPlanSVG data={data} showHeatmap={showHeatmapOverlay} />

          {/* Active Escalation Timeline & Dispatch Log */}
          <div style={{ display: 'grid', gridTemplateColumns: compact ? '1fr' : '1fr 1fr', gap: 12 }}>
            <div className="card-subtle">
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Activity size={14} color="var(--teal)" /> Live Alert &amp; Escalation Timeline
              </div>
              {data.alerts.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  No SOS alerts triggered yet. Trigger Silent SOS in the Doctor App to watch real-time escalation.
                </div>
              ) : (
                data.alerts.slice(0, 3).map((a) => (
                  <div
                    key={a.alert_id}
                    style={{
                      borderLeft: `3px solid ${
                        a.status === 'active'
                          ? 'var(--crimson)'
                          : a.status === 'acknowledged'
                          ? 'var(--teal)'
                          : '#64748b'
                      }`,
                      paddingLeft: 10,
                      marginBottom: 10,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700 }}>
                      <span>
                        {a.alert_id} • {a.doctor_name}
                      </span>
                      <span className={`badge ${a.status === 'active' ? 'badge-high' : 'badge-low'}`}>
                        {a.status.toUpperCase()} (L{a.escalation_level})
                      </span>
                    </div>
                    <div style={{ fontSize: 11, color: '#fcd34d', marginBottom: 4 }}>{a.location_label}</div>
                    {a.timeline.map((ev, i) => (
                      <div key={i} style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 2 }}>
                        • {ev.message}
                      </div>
                    ))}
                  </div>
                ))
              )}
            </div>

            <div className="card-subtle">
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>
                SMS / Trusted Contacts / 112 Dispatch Log
              </div>
              {data.dispatchLogs.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  SMS fallback, trusted contact alerts, and 112 auto-forwards appear here when triggered.
                </div>
              ) : (
                data.dispatchLogs.slice(0, 6).map((log) => (
                  <div
                    key={log.id}
                    style={{
                      fontSize: 11,
                      padding: '6px 8px',
                      background: '#0b1628',
                      borderRadius: 6,
                      border: '1px solid var(--border)',
                      marginBottom: 6,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                      <span style={{ color: log.channel === 'POLICE_112_SIM' ? '#fda4af' : 'var(--teal)' }}>
                        [{log.channel}]
                      </span>
                      <span style={{ color: 'var(--muted)' }}>
                        {new Date(log.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                    <div style={{ color: 'var(--text)', marginTop: 2 }}>{log.message}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Risk Heatmap & Analytics */}
      {subTab === 'heatmap' && (
        <div style={{ display: 'grid', gridTemplateColumns: compact ? '1fr' : '1.2fr 1fr', gap: 12 }}>
          <div className="card-subtle">
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 10 }}>
              Zone Risk &amp; Guard Deployment Priority
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              {[...data.beacons]
                .sort((a, b) => b.base_incidents - a.base_incidents)
                .map((b) => (
                  <div
                    key={b.beacon_id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '7px 10px',
                      background: '#0b1628',
                      borderRadius: 8,
                      border: '1px solid var(--border)',
                      fontSize: 12,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700 }}>
                        {b.building} — {b.room_name}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                        Avg response: {b.avg_response_sec}s • {b.beacon_id}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontWeight: 700 }}>{b.base_incidents} inc</span>
                      <span
                        className={`badge ${
                          b.risk_level === 'high'
                            ? 'badge-high'
                            : b.risk_level === 'medium'
                            ? 'badge-med'
                            : 'badge-low'
                        }`}
                      >
                        {b.risk_level.toUpperCase()}
                      </span>
                    </div>
                  </div>
                ))}
            </div>
          </div>

          <div className="card-subtle">
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 10 }}>
              Night-Shift Risk by Time Slot (20:00 – 06:00)
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {data.hourlyRiskSlots.map((slot) => (
                <div key={slot.slot}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 4 }}>
                    <span style={{ fontWeight: 600 }}>{slot.slot}</span>
                    <span style={{ color: 'var(--muted)' }}>
                      {slot.incidents} incidents • {slot.checkInFailures} missed check-ins
                    </span>
                  </div>
                  <div style={{ height: 10, background: '#0b1628', borderRadius: 999, overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${Math.min(100, slot.incidents * 8.5)}%`,
                        height: '100%',
                        background:
                          slot.incidents >= 8
                            ? 'var(--crimson)'
                            : slot.incidents >= 4
                            ? 'var(--amber)'
                            : 'var(--teal)',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div
              style={{
                marginTop: 14,
                padding: 10,
                borderRadius: 8,
                background: 'rgba(20, 184, 166, 0.1)',
                border: '1px solid rgba(20, 184, 166, 0.3)',
                fontSize: 11,
                color: '#99f6e4',
              }}
            >
              <strong>Recommendation:</strong> Redeploy 1 additional guard to Block B Floor 2 &amp;
              Basement Parking between <strong>00:00 – 04:00</strong> to cut arrival time below 40s.
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SHA-256 Evidence Vault */}
      {subTab === 'vault' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div
            className="card-subtle"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
              borderColor: evidenceData?.verification?.valid ? 'var(--teal)' : 'var(--crimson)',
            }}
          >
            <div>
              <div style={{ fontSize: 13, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Lock size={15} color="var(--teal)" />
                Tamper-Evident SHA-256 Hash-Chained Incident Log (ICC Access Only)
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                {evidenceData?.verification?.reason || 'Verifying chain...'}
              </div>
            </div>
            <span
              className={`badge ${
                evidenceData?.verification?.valid ? 'badge-low' : 'badge-high'
              }`}
            >
              {evidenceData?.verification?.valid ? 'CHAIN VALID ✓' : 'TAMPER DETECTED ✕'}
            </span>
          </div>

          {inspectedBlock && (
            <div className="card-subtle" style={{ borderColor: 'var(--teal)', background: '#0b1628' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--teal)' }}>
                  Decrypted AES-256-GCM Evidence (Block #{inspectedBlock.block.index} — Access Logged)
                </span>
                <button
                  className="btn btn-ghost"
                  style={{ padding: '3px 8px', fontSize: 11 }}
                  onClick={() => setInspectedBlock(null)}
                >
                  Close
                </button>
              </div>
              <pre className="mono" style={{ fontSize: 11, margin: 0, overflowX: 'auto', color: '#e2e8f0' }}>
                {JSON.stringify(inspectedBlock.decrypted, null, 2)}
              </pre>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {evidenceData?.blocks
              ?.slice()
              .reverse()
              .map((b) => (
                <div key={b.index} className="card-subtle" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                    <div style={{ fontSize: 12, fontWeight: 700 }}>
                      Block #{b.index} • <span className="mono">{b.alert_id}</span> • {b.event_type}
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="btn btn-ghost"
                        style={{ padding: '4px 9px', fontSize: 11 }}
                        onClick={() => handleInspect(b.index)}
                      >
                        <Eye size={12} /> Inspect (Audited)
                      </button>
                      <button
                        className="btn btn-ghost"
                        style={{ padding: '4px 9px', fontSize: 11, color: '#fda4af' }}
                        onClick={() => handleSimulateTamper(b.index)}
                        title="Demo: alter record without re-hashing to prove tamper detection"
                      >
                        <AlertOctagon size={12} /> Simulate Tamper
                      </button>
                    </div>
                  </div>
                  <div style={{ fontSize: 12 }}>{b.summary}</div>
                  <div className="mono" style={{ fontSize: 10, color: 'var(--muted)', wordBreak: 'break-all' }}>
                    Prev: {b.previous_hash.slice(0, 24)}... → Hash: {b.hash.slice(0, 24)}... ({b.algorithm})
                  </div>
                  {b.access_log.length > 0 && (
                    <div style={{ fontSize: 10, color: '#5eead4' }}>
                      Audit Log: Viewed {b.access_log.length}x (latest by {b.access_log[0].accessed_by} at{' '}
                      {new Date(b.access_log[0].timestamp).toLocaleTimeString()})
                    </div>
                  )}
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
