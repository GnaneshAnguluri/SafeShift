import React, { useState, useEffect, useRef } from 'react';
import {
  ShieldAlert,
  Bluetooth,
  Clock,
  Footprints,
  Lock,
  Smartphone,
  Power,
  CheckCircle2,
  Radio,
  WifiOff,
  X,
} from 'lucide-react';

export default function DoctorApp({ data, actions, compact = false }) {
  const doctors = data.users.filter((u) => u.role === 'doctor');
  const [selectedDocId, setSelectedDocId] = useState(doctors[0]?.id || 'doc-1');
  const doctor = doctors.find((d) => d.id === selectedDocId) || doctors[0];

  const [offlineSms, setOfflineSms] = useState(false);
  const [cancelCountdown, setCancelCountdown] = useState(null);
  const [pendingTriggerType, setPendingTriggerType] = useState(null);
  const [busy, setBusy] = useState(false);
  const cancelTimerRef = useRef(null);

  const currentBeacon =
    data.beacons.find((b) => b.beacon_id === doctor?.current_beacon_id) || data.beacons[0];

  const activeAlert = data.alerts.find(
    (a) => a.user_id === doctor?.id && (a.status === 'active' || a.status === 'acknowledged')
  );

  const activeTimer = data.checkInTimers.find(
    (c) => c.user_id === doctor?.id && c.status === 'active'
  );

  const activeEscort = data.escortRequests.find(
    (e) => e.user_id === doctor?.id && e.status !== 'completed'
  );

  // Check-in timer countdown display
  const [checkInRemaining, setCheckInRemaining] = useState(null);
  useEffect(() => {
    if (!activeTimer) {
      setCheckInRemaining(null);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.round((new Date(activeTimer.expires_at) - Date.now()) / 1000));
      setCheckInRemaining(diff);
      if (diff === 0 && !activeAlert) {
        // Auto-trigger missed check-in SOS
        actions.triggerSOS({
          user_id: doctor.id,
          trigger_type: 'missed_checkin',
          beacon_id: doctor.current_beacon_id,
          offline_sms_fallback: offlineSms,
        });
        actions.confirmCheckIn(activeTimer.id);
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [activeTimer, activeAlert, doctor, offlineSms, actions]);

  // Real device shake detection (for mobile browsers)
  useEffect(() => {
    let lastX = 0,
      lastY = 0,
      lastZ = 0,
      lastTime = 0;
    const onMotion = (e) => {
      const acc = e.accelerationIncludingGravity;
      if (!acc) return;
      const now = Date.now();
      if (now - lastTime < 250) return;
      const delta = Math.abs(acc.x - lastX) + Math.abs(acc.y - lastY) + Math.abs(acc.z - lastZ);
      if (delta > 32 && !activeAlert && cancelCountdown === null) {
        initiateSilentSOS('shake');
      }
      lastX = acc.x;
      lastY = acc.y;
      lastZ = acc.z;
      lastTime = now;
    };
    window.addEventListener('devicemotion', onMotion);
    return () => window.removeEventListener('devicemotion', onMotion);
  });

  // 4-second silent cancel window to prevent false alarms
  function initiateSilentSOS(triggerType, immediate = false) {
    if (activeAlert || busy) return;
    if (immediate) {
      fireSOS(triggerType);
      return;
    }
    setPendingTriggerType(triggerType);
    setCancelCountdown(4);
  }

  useEffect(() => {
    if (cancelCountdown === null) return;
    if (cancelCountdown === 0) {
      const t = pendingTriggerType || 'silent_tap';
      setCancelCountdown(null);
      setPendingTriggerType(null);
      fireSOS(t);
      return;
    }
    cancelTimerRef.current = setTimeout(() => {
      setCancelCountdown((c) => (c !== null ? c - 1 : null));
    }, 1000);
    return () => clearTimeout(cancelTimerRef.current);
  }, [cancelCountdown]);

  function cancelPendingSOS() {
    clearTimeout(cancelTimerRef.current);
    setCancelCountdown(null);
    setPendingTriggerType(null);
  }

  async function fireSOS(triggerType) {
    setBusy(true);
    try {
      await actions.triggerSOS({
        user_id: doctor.id,
        trigger_type: triggerType,
        beacon_id: doctor.current_beacon_id,
        offline_sms_fallback: offlineSms,
      });
    } finally {
      setBusy(false);
    }
  }

  const floorLabel =
    currentBeacon.floor === -1
      ? 'Basement B1'
      : currentBeacon.floor === 0
      ? 'Ground Floor'
      : `Floor ${currentBeacon.floor}`;

  return (
    <div className={compact ? 'card' : 'phone-frame'} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--teal)', letterSpacing: 0.8 }}>
            DOCTOR APP • NIGHT SHIFT
          </div>
          <select
            className="select-input"
            style={{ marginTop: 4, fontWeight: 600 }}
            value={doctor.id}
            onChange={(e) => setSelectedDocId(e.target.value)}
          >
            {doctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.department})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Consent & Shift Status */}
      <div className="card-subtle" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div>
          <div style={{ fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5 }}>
            <Lock size={13} color="var(--teal)" />
            Shift-Only Location Consent
          </div>
          <div style={{ fontSize: 11, color: 'var(--muted)' }}>
            {doctor.shift_window} • Safety only, not surveillance
          </div>
        </div>
        <button
          className={`btn ${doctor.consent_shift_tracking ? 'btn-teal' : 'btn-ghost'}`}
          style={{ padding: '5px 10px', fontSize: 11 }}
          onClick={() =>
            actions.updateDoctorStatus({
              user_id: doctor.id,
              consent_shift_tracking: !doctor.consent_shift_tracking,
            })
          }
        >
          {doctor.consent_shift_tracking ? 'Active' : 'Paused'}
        </button>
      </div>

      {/* Simulated BLE Indoor Beacon */}
      <div className="card-subtle">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--teal)', display: 'flex', alignItems: 'center', gap: 5 }}>
            <Bluetooth size={13} /> NEAREST ESP32 BLE BEACON
          </span>
          <span className="badge badge-teal">-54 dBm</span>
        </div>
        <select
          className="select-input"
          value={doctor.current_beacon_id}
          onChange={(e) =>
            actions.updateDoctorStatus({
              user_id: doctor.id,
              current_beacon_id: e.target.value,
            })
          }
        >
          {data.beacons.map((b) => (
            <option key={b.beacon_id} value={b.beacon_id}>
              {b.building}, {b.floor === -1 ? 'B1' : b.floor === 0 ? 'G' : `F${b.floor}`} — {b.room_name} ({b.beacon_id})
            </option>
          ))}
        </select>
        <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>
          Indoor Lock: <strong style={{ color: 'var(--text)' }}>{currentBeacon.building}, {floorLabel}, {currentBeacon.room_name}</strong>
        </div>
      </div>

      {/* Silent SOS Section */}
      {cancelCountdown !== null ? (
        <div
          className="card-subtle pulse-ring"
          style={{
            borderColor: 'var(--crimson)',
            background: 'rgba(190, 18, 60, 0.2)',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 700, color: '#fda4af' }}>
            Silent SOS sending in {cancelCountdown}s ({pendingTriggerType})
          </div>
          <div style={{ fontSize: 11, color: 'var(--muted)', margin: '4px 0 10px' }}>
            No sound or flash on screen. Tap cancel if accidental.
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-ghost" style={{ flex: 1 }} onClick={cancelPendingSOS}>
              <X size={14} /> Cancel False Alarm
            </button>
            <button
              className="btn btn-crimson"
              style={{ flex: 1 }}
              onClick={() => {
                const t = pendingTriggerType;
                cancelPendingSOS();
                fireSOS(t);
              }}
            >
              Send Now
            </button>
          </div>
        </div>
      ) : activeAlert ? (
        <div
          className="card-subtle"
          style={{
            borderColor: activeAlert.status === 'acknowledged' ? 'var(--green)' : 'var(--crimson)',
            background:
              activeAlert.status === 'acknowledged'
                ? 'rgba(16, 185, 129, 0.14)'
                : 'rgba(225, 29, 72, 0.16)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12, fontWeight: 800 }}>
              {activeAlert.status === 'acknowledged' ? 'GUARD EN ROUTE' : 'SILENT SOS ACTIVE'}
            </span>
            <span className="badge badge-high">Level {activeAlert.escalation_level}</span>
          </div>
          <div style={{ fontSize: 12, marginTop: 6 }}>
            Alert <span className="mono">{activeAlert.alert_id}</span> • {activeAlert.location_label}
          </div>
          {activeAlert.acknowledged_by ? (
            <div style={{ fontSize: 12, color: '#6ee7b7', marginTop: 6, fontWeight: 600 }}>
              ✓ {activeAlert.acknowledged_by.name} accepted in {activeAlert.ack_time_sec}s
            </div>
          ) : (
            <div style={{ fontSize: 11, color: '#fda4af', marginTop: 6 }}>
              Audio snippet encrypting • Auto-escalating if unacknowledged...
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button
            className="sos-hero-btn"
            onClick={() => initiateSilentSOS('silent_tap')}
            disabled={busy}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldAlert size={20} /> SILENT SOS
            </span>
            <span style={{ fontSize: 11, fontWeight: 500, opacity: 0.9 }}>
              No sound • Sends indoor room + encrypted audio
            </span>
          </button>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              className="btn btn-ghost"
              onClick={() => initiateSilentSOS('shake', true)}
              title="Simulates phone shake trigger immediately"
            >
              <Smartphone size={14} color="#fda4af" /> Shake Trigger
            </button>
            <button
              className="btn btn-ghost"
              onClick={() => initiateSilentSOS('power_x3', true)}
              title="Simulates pressing power button 3 times"
            >
              <Power size={14} color="#fda4af" /> Power ×3
            </button>
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: 11,
              color: 'var(--muted)',
              cursor: 'pointer',
              padding: '2px 4px',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <WifiOff size={12} /> Basement / Offline SMS Fallback
            </span>
            <input
              type="checkbox"
              checked={offlineSms}
              onChange={(e) => setOfflineSms(e.target.checked)}
            />
          </label>
        </div>
      )}

      {/* Prevention Layer Tools */}
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', marginBottom: 8 }}>
          PREVENTION TOOLS
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {/* Check-in Timer */}
          {activeTimer ? (
            <div className="card-subtle" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#fcd34d' }}>
                  Check-in Timer: {checkInRemaining}s
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>Auto-SOS if missed</div>
              </div>
              <button
                className="btn btn-teal"
                style={{ padding: '6px 10px', fontSize: 12 }}
                onClick={() => actions.confirmCheckIn(activeTimer.id)}
              >
                <CheckCircle2 size={14} /> I&apos;m OK
              </button>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button
                className="btn btn-ghost"
                style={{ fontSize: 12 }}
                onClick={() => actions.startCheckIn({ user_id: doctor.id, duration_sec: 30 })}
              >
                <Clock size={14} color="var(--teal)" /> 30s Check-in
              </button>
              <button
                className="btn btn-ghost"
                style={{ fontSize: 12 }}
                onClick={() =>
                  actions.logOccupancy({
                    user_id: doctor.id,
                    beacon_id: doctor.current_beacon_id,
                    status: 'occupied',
                  })
                }
              >
                <Radio size={14} color="var(--teal)" /> Log Room Entry
              </button>
            </div>
          )}

          {/* Escort to Parking */}
          {activeEscort ? (
            <div className="card-subtle" style={{ fontSize: 12 }}>
              <div style={{ fontWeight: 700, color: 'var(--teal)' }}>
                Escort {activeEscort.status.toUpperCase()}
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                {activeEscort.assigned_guard} • {activeEscort.from_label} → Parking
              </div>
            </div>
          ) : (
            <button
              className="btn btn-ghost"
              style={{ width: '100%', fontSize: 12 }}
              onClick={() =>
                actions.requestEscort({
                  user_id: doctor.id,
                  from_beacon_id: doctor.current_beacon_id,
                  to_beacon_id: 'BLE-P1-PKG',
                })
              }
            >
              <Footprints size={14} color="var(--teal)" /> Request Escort to Parking
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
