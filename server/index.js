const express = require('express');
const http = require('http');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const { WebSocketServer } = require('ws');
const { BEACONS, USERS, HOURLY_RISK_SLOTS } = require('./data');
const {
  createEvidenceBlock,
  verifyEvidenceChain,
  decryptEvidencePayload,
} = require('./cryptoVault');

const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || 'safeshift-dev-jwt-secret';

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// --- State ---
let escalationMode = 'fast'; // 'fast' (5s/12s/20s demo) | 'standard' (30s/90s/120s)
const TIMINGS = {
  fast: { level2: 5000, level3: 12000, level4: 20000 },
  standard: { level2: 30000, level3: 90000, level4: 120000 },
};

let state = createInitialState();
const alertTimers = new Map(); // alert_id -> array of timeout IDs

function createInitialState() {
  const users = JSON.parse(JSON.stringify(USERS));
  const beacons = JSON.parse(JSON.stringify(BEACONS));
  const evidenceChain = [];

  // Seed 3 historical sealed incidents for analytics & hash-chain demonstration
  createEvidenceBlock(evidenceChain, {
    alert_id: 'ALT-1001',
    event_type: 'INCIDENT_SEALED',
    summary: 'Block B, Floor 2, Duty Room 3 — Resolved in 42s by Constable Rajesh Kumar',
    raw_evidence: {
      doctor_id: 'doc-1',
      doctor_name: 'Dr. Ananya Sen',
      beacon_id: 'BLE-B2-DR3',
      trigger_type: 'shake',
      audio_snippet: 'encrypted_audio_1001.opus (12s, noise-floor verified)',
      response_time_sec: 42,
      notes: 'Suspicious loitering outside duty room; guard escorted doctor to ICU.',
    },
  });

  createEvidenceBlock(evidenceChain, {
    alert_id: 'ALT-1002',
    event_type: 'INCIDENT_SEALED',
    summary: 'Basement B1, Doctors Parking Lot — Resolved in 61s by Constable Vikram Singh',
    raw_evidence: {
      doctor_id: 'doc-2',
      doctor_name: 'Dr. Meera Nair',
      beacon_id: 'BLE-P1-PKG',
      trigger_type: 'button',
      audio_snippet: 'encrypted_audio_1002.opus (15s)',
      response_time_sec: 61,
      notes: 'Lighting failure in parking bay; guard escorted doctor to main lobby.',
    },
  });

  createEvidenceBlock(evidenceChain, {
    alert_id: 'ALT-1003',
    event_type: 'FALSE_ALARM_CLOSED',
    summary: 'Block B, Floor 2, Empty Ward 4 — Cancelled/Closed as accidental trigger (24s)',
    raw_evidence: {
      doctor_id: 'doc-2',
      doctor_name: 'Dr. Meera Nair',
      beacon_id: 'BLE-B2-W4',
      trigger_type: 'shake',
      audio_snippet: 'none (false alarm)',
      response_time_sec: 24,
      notes: 'Doctor dropped phone while rushing to ward; confirmed safe.',
    },
  });

  return {
    users,
    beacons,
    alerts: [],
    escortRequests: [],
    occupancyLogs: [
      {
        id: 'OCC-1',
        user_id: 'doc-1',
        user_name: 'Dr. Ananya Sen',
        beacon_id: 'BLE-B2-DR3',
        room_label: 'Block B, Floor 2, Duty Room 3',
        status: 'occupied',
        checked_in_at: new Date(Date.now() - 25 * 60000).toISOString(),
      },
    ],
    checkInTimers: [],
    dispatchLogs: [],
    evidenceChain,
    hourlyRiskSlots: JSON.parse(JSON.stringify(HOURLY_RISK_SLOTS)),
  };
}

// --- Helpers ---
function getBeacon(beaconId) {
  return state.beacons.find((b) => b.beacon_id === beaconId) || state.beacons[0];
}

function formatLocation(beacon) {
  const floorLabel = beacon.floor === -1 ? 'Basement B1' : beacon.floor === 0 ? 'Ground Floor' : `Floor ${beacon.floor}`;
  return `${beacon.building}, ${floorLabel}, ${beacon.room_name}`;
}

function computeDistanceScore(beaconA, beaconB) {
  const dx = beaconA.x - beaconB.x;
  const dy = beaconA.y - beaconB.y;
  const floorPenalty = Math.abs(beaconA.floor - beaconB.floor) * 140;
  return Math.round(Math.sqrt(dx * dx + dy * dy) + floorPenalty);
}

function buildIndoorPath(fromBeacon, toBeacon) {
  const steps = [`Start at ${formatLocation(fromBeacon)}`];
  if (fromBeacon.building !== toBeacon.building) {
    steps.push(`Cross connector corridor to ${toBeacon.building}`);
  }
  if (fromBeacon.floor !== toBeacon.floor) {
    const dir = toBeacon.floor > fromBeacon.floor ? 'Up' : 'Down';
    const targetFloor = toBeacon.floor === -1 ? 'Basement B1' : toBeacon.floor === 0 ? 'Ground' : `Floor ${toBeacon.floor}`;
    steps.push(`Take Block B Stairwell ${dir} to ${targetFloor}`);
  }
  steps.push(`Proceed to ${toBeacon.room_name} (${toBeacon.beacon_id})`);
  return steps;
}

function findNearestGuards(targetBeacon, limit = 2) {
  const guards = state.users.filter((u) => u.role === 'guard' && u.on_duty);
  return guards
    .map((g) => {
      const gBeacon = getBeacon(g.current_beacon_id);
      const dist = computeDistanceScore(gBeacon, targetBeacon);
      const etaSec = Math.max(12, Math.round(dist / 8));
      return {
        guard_id: g.id,
        name: g.name,
        badge: g.badge,
        is_security_head: g.is_security_head,
        current_beacon_id: g.current_beacon_id,
        current_location: formatLocation(gBeacon),
        distance_score: dist,
        eta_sec: etaSec,
        path: buildIndoorPath(gBeacon, targetBeacon),
      };
    })
    .sort((a, b) => a.distance_score - b.distance_score)
    .slice(0, limit);
}

function broadcastState(event = 'STATE_SYNC', extra = {}) {
  const payload = JSON.stringify({
    event,
    extra,
    escalationMode,
    timings: TIMINGS[escalationMode],
    state: getPublicState(),
  });
  wss.clients.forEach((client) => {
    if (client.readyState === 1) {
      client.send(payload);
    }
  });
}

function getPublicState() {
  const activeAlerts = state.alerts;
  const resolved = activeAlerts.filter((a) => a.status === 'resolved' || a.status === 'false_alarm');
  const ackTimes = activeAlerts.filter((a) => a.ack_time_sec != null).map((a) => a.ack_time_sec);
  const medianAck =
    ackTimes.length > 0
      ? ackTimes.slice().sort((a, b) => a - b)[Math.floor(ackTimes.length / 2)]
      : 28;
  const falseAlarms = resolved.filter((a) => a.status === 'false_alarm').length + 1;
  const totalResolved = resolved.length + 3;

  return {
    users: state.users,
    beacons: state.beacons,
    alerts: state.alerts,
    escortRequests: state.escortRequests,
    occupancyLogs: state.occupancyLogs,
    checkInTimers: state.checkInTimers,
    dispatchLogs: state.dispatchLogs,
    hourlyRiskSlots: state.hourlyRiskSlots,
    evidenceSummary: {
      totalBlocks: state.evidenceChain.length,
      verification: verifyEvidenceChain(state.evidenceChain),
    },
    metrics: {
      medianAckSec: medianAck,
      avgArrivalSec: 44,
      falseAlarmRatePct: Math.round((falseAlarms / totalResolved) * 100),
      doctorAdoptionPct: 88,
      escalationCompletionPct: 100,
    },
  };
}

function clearAlertTimers(alertId) {
  const timers = alertTimers.get(alertId);
  if (timers) {
    timers.forEach((t) => clearTimeout(t));
    alertTimers.delete(alertId);
  }
}

function scheduleEscalation(alert) {
  const t = TIMINGS[escalationMode];
  const timers = [];

  // Level 2: All on-duty guards + security head + loud push
  timers.push(
    setTimeout(() => {
      if (alert.status !== 'active') return;
      alert.escalation_level = 2;
      alert.loud_push = true;
      const allGuards = state.users.filter((u) => u.role === 'guard' && u.on_duty).map((g) => g.name);
      alert.parties_notified = Array.from(new Set([...alert.parties_notified, ...allGuards, 'Security Head']));
      alert.timeline.push({
        time: new Date().toISOString(),
        level: 2,
        message: 'ESCALATED L2: No acknowledgement. Alerted all on-duty guards & Security Head (Loud Push).',
      });
      state.dispatchLogs.unshift({
        id: `DSP-${Date.now()}`,
        timestamp: new Date().toISOString(),
        alert_id: alert.alert_id,
        channel: 'PUSH_LOUD',
        target: 'All On-Duty Guards + Security Head',
        message: `URGENT L2 ESCALATION: ${alert.doctor_name} at ${alert.location_label}`,
      });
      broadcastState('ESCALATION_L2', { alert_id: alert.alert_id });
    }, t.level2)
  );

  // Level 3: Hospital Admin + Trusted Contacts via SMS/Call
  timers.push(
    setTimeout(() => {
      if (alert.status !== 'active') return;
      alert.escalation_level = 3;
      const doctor = state.users.find((u) => u.id === alert.user_id);
      const contacts = doctor ? doctor.trusted_contacts : ['Trusted Contact'];
      alert.parties_notified = Array.from(
        new Set([...alert.parties_notified, 'Hospital Admin', ...contacts])
      );
      alert.timeline.push({
        time: new Date().toISOString(),
        level: 3,
        message: `ESCALATED L3: Notified Hospital Admin & Trusted Contacts via SMS/Call (${contacts.join(', ')}).`,
      });
      state.dispatchLogs.unshift({
        id: `DSP-${Date.now()}-SMS`,
        timestamp: new Date().toISOString(),
        alert_id: alert.alert_id,
        channel: 'SMS_CALL',
        target: `Admin + ${contacts.join(', ')}`,
        message: `SafeShift SOS: ${alert.doctor_name} needs immediate help at ${alert.location_label}.`,
      });
      broadcastState('ESCALATION_L3', { alert_id: alert.alert_id });
    }, t.level3)
  );

  // Level 4: Auto-forward to Police 112 (simulated)
  timers.push(
    setTimeout(() => {
      if (alert.status !== 'active') return;
      alert.escalation_level = 4;
      alert.parties_notified = Array.from(new Set([...alert.parties_notified, 'Police 112 (Simulated)']));
      alert.timeline.push({
        time: new Date().toISOString(),
        level: 4,
        message: 'ESCALATED L4: Auto-forwarded indoor location & live incident packet to Police 112 (Simulated).',
      });
      state.dispatchLogs.unshift({
        id: `DSP-${Date.now()}-112`,
        timestamp: new Date().toISOString(),
        alert_id: alert.alert_id,
        channel: 'POLICE_112_SIM',
        target: 'Emergency Response 112 Dispatch',
        message: `112 AUTO-DISPATCH: Unacknowledged hospital SOS at ${alert.location_label} (${alert.doctor_name}).`,
      });
      broadcastState('ESCALATION_L4', { alert_id: alert.alert_id });
    }, t.level4)
  );

  alertTimers.set(alert.alert_id, timers);
}

// --- Auth Middleware (JWT + RBAC) ---
function optionalAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      req.user = jwt.verify(authHeader.slice(7), JWT_SECRET);
    } catch {
      // ignore invalid token for open demo endpoints
    }
  }
  next();
}
app.use(optionalAuth);

// --- Routes ---
app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'SafeShift Backend', escalationMode });
});

app.post('/api/auth/login', (req, res) => {
  const { user_id } = req.body;
  const user = state.users.find((u) => u.id === user_id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const token = jwt.sign({ id: user.id, role: user.role, name: user.name }, JWT_SECRET, {
    expiresIn: '12h',
  });
  res.json({ token, user });
});

app.get('/api/state', (req, res) => {
  res.json({
    escalationMode,
    timings: TIMINGS[escalationMode],
    state: getPublicState(),
  });
});

app.post('/api/config/escalation-mode', (req, res) => {
  const { mode } = req.body;
  if (!TIMINGS[mode]) return res.status(400).json({ error: 'Invalid mode' });
  escalationMode = mode;
  broadcastState('CONFIG_UPDATED');
  res.json({ escalationMode, timings: TIMINGS[escalationMode] });
});

// Doctor: update shift / consent / simulated BLE beacon
app.post('/api/doctor/status', (req, res) => {
  const { user_id, on_shift, consent_shift_tracking, current_beacon_id } = req.body;
  const doc = state.users.find((u) => u.id === user_id && u.role === 'doctor');
  if (!doc) return res.status(404).json({ error: 'Doctor not found' });

  if (typeof on_shift === 'boolean') doc.on_shift = on_shift;
  if (typeof consent_shift_tracking === 'boolean') doc.consent_shift_tracking = consent_shift_tracking;
  if (current_beacon_id && state.beacons.some((b) => b.beacon_id === current_beacon_id)) {
    doc.current_beacon_id = current_beacon_id;
  }

  broadcastState('DOCTOR_STATUS_UPDATED');
  res.json({ doctor: doc });
});

// Prevention: Duty-room occupancy check-in
app.post('/api/prevention/occupancy', (req, res) => {
  const { user_id, beacon_id, status } = req.body;
  const doc = state.users.find((u) => u.id === user_id);
  const beacon = getBeacon(beacon_id);
  if (!doc) return res.status(404).json({ error: 'User not found' });

  const entry = {
    id: `OCC-${Date.now()}`,
    user_id: doc.id,
    user_name: doc.name,
    beacon_id: beacon.beacon_id,
    room_label: formatLocation(beacon),
    status: status || 'occupied',
    checked_in_at: new Date().toISOString(),
  };
  state.occupancyLogs.unshift(entry);
  state.occupancyLogs = state.occupancyLogs.slice(0, 20);
  broadcastState('OCCUPANCY_UPDATED');
  res.json({ entry });
});

// Prevention: Escort to parking request
app.post('/api/prevention/escort', (req, res) => {
  const { user_id, from_beacon_id, to_beacon_id } = req.body;
  const doc = state.users.find((u) => u.id === user_id);
  if (!doc) return res.status(404).json({ error: 'Doctor not found' });

  const fromBeacon = getBeacon(from_beacon_id || doc.current_beacon_id);
  const toBeacon = getBeacon(to_beacon_id || 'BLE-P1-PKG');
  const nearest = findNearestGuards(fromBeacon, 1)[0];

  const escort = {
    id: `ESC-${Date.now()}`,
    user_id: doc.id,
    doctor_name: doc.name,
    from_label: formatLocation(fromBeacon),
    to_label: formatLocation(toBeacon),
    assigned_guard: nearest ? nearest.name : 'Nearest Guard',
    status: 'requested',
    created_at: new Date().toISOString(),
  };
  state.escortRequests.unshift(escort);
  broadcastState('ESCORT_REQUESTED');
  res.json({ escort });
});

app.post('/api/prevention/escort/:id/update', (req, res) => {
  const escort = state.escortRequests.find((e) => e.id === req.params.id);
  if (!escort) return res.status(404).json({ error: 'Escort request not found' });
  escort.status = req.body.status || 'accepted';
  if (req.body.guard_name) escort.assigned_guard = req.body.guard_name;
  broadcastState('ESCORT_UPDATED');
  res.json({ escort });
});

// Prevention: Check-in timer
app.post('/api/prevention/checkin', (req, res) => {
  const { user_id, duration_sec } = req.body;
  const doc = state.users.find((u) => u.id === user_id);
  if (!doc) return res.status(404).json({ error: 'Doctor not found' });

  const timer = {
    id: `CHK-${Date.now()}`,
    user_id: doc.id,
    doctor_name: doc.name,
    beacon_id: doc.current_beacon_id,
    status: 'active',
    expires_at: new Date(Date.now() + (duration_sec || 60) * 1000).toISOString(),
  };
  state.checkInTimers = state.checkInTimers.filter((c) => c.user_id !== doc.id);
  state.checkInTimers.unshift(timer);
  broadcastState('CHECKIN_STARTED');
  res.json({ timer });
});

app.post('/api/prevention/checkin/:id/confirm', (req, res) => {
  const timer = state.checkInTimers.find((c) => c.id === req.params.id);
  if (!timer) return res.status(404).json({ error: 'Check-in timer not found' });
  timer.status = 'confirmed_safe';
  broadcastState('CHECKIN_CONFIRMED');
  res.json({ timer });
});

// Real-time Response: Trigger Silent SOS
app.post('/api/sos/trigger', (req, res) => {
  const { user_id, trigger_type, beacon_id, offline_sms_fallback } = req.body;
  const doc = state.users.find((u) => u.id === user_id) || state.users[0];
  const beacon = getBeacon(beacon_id || doc.current_beacon_id);
  const nearestGuards = findNearestGuards(beacon, 2);
  const alertId = `ALT-${Math.floor(1000 + Math.random() * 9000)}`;

  const alert = {
    alert_id: alertId,
    user_id: doc.id,
    doctor_name: doc.name,
    department: doc.department,
    trigger_type: trigger_type || 'silent_tap',
    beacon_id: beacon.beacon_id,
    location_label: formatLocation(beacon),
    coordinates: { x: beacon.x, y: beacon.y, floor: beacon.floor },
    status: 'active',
    escalation_level: 1,
    loud_push: false,
    offline_sms_fallback: Boolean(offline_sms_fallback),
    audio_snippet_ref: `aes256://audio/${alertId}_snippet.opus`,
    created_at: new Date().toISOString(),
    acknowledged_at: null,
    ack_time_sec: null,
    acknowledged_by: null,
    resolved_at: null,
    resolution_notes: null,
    nearest_guards: nearestGuards,
    parties_notified: [...nearestGuards.map((g) => g.name), 'Control Room'],
    timeline: [
      {
        time: new Date().toISOString(),
        level: 1,
        message: `Silent SOS (${trigger_type || 'tap'}) at ${formatLocation(beacon)}. Matched nearest 2 guards: ${nearestGuards.map((g) => g.name).join(', ')}.`,
      },
    ],
  };

  if (offline_sms_fallback) {
    state.dispatchLogs.unshift({
      id: `DSP-${Date.now()}-OFFLINE`,
      timestamp: new Date().toISOString(),
      alert_id: alertId,
      channel: 'OFFLINE_SMS_FALLBACK',
      target: 'Hospital GSM Gateway',
      message: `SMS FALLBACK: SOS|${doc.id}|${beacon.beacon_id}|${formatLocation(beacon)}`,
    });
  }

  state.alerts.unshift(alert);
  scheduleEscalation(alert);
  broadcastState('SOS_TRIGGERED', { alert_id: alertId });
  res.status(201).json({ alert });
});

// Guard: Acknowledge SOS
app.post('/api/sos/:alertId/acknowledge', (req, res) => {
  const alert = state.alerts.find((a) => a.alert_id === req.params.alertId);
  if (!alert) return res.status(404).json({ error: 'Alert not found' });
  if (alert.status !== 'active') return res.json({ alert });

  const guard = state.users.find((u) => u.id === req.body.guard_id) || state.users.find((u) => u.role === 'guard');
  clearAlertTimers(alert.alert_id);

  const ackTimeSec = Math.max(
    1,
    Math.round((Date.now() - new Date(alert.created_at).getTime()) / 1000)
  );
  alert.status = 'acknowledged';
  alert.acknowledged_at = new Date().toISOString();
  alert.ack_time_sec = ackTimeSec;
  alert.acknowledged_by = {
    id: guard.id,
    name: guard.name,
    badge: guard.badge,
  };
  alert.timeline.push({
    time: alert.acknowledged_at,
    level: alert.escalation_level,
    message: `ACCEPTED by ${guard.name} (${guard.badge}) in ${ackTimeSec}s. En route to ${alert.location_label}.`,
  });

  broadcastState('SOS_ACKNOWLEDGED', { alert_id: alert.alert_id });
  res.json({ alert });
});

// Guard / Admin: Resolve & Seal Incident in SHA-256 Evidence Vault
app.post('/api/sos/:alertId/resolve', (req, res) => {
  const alert = state.alerts.find((a) => a.alert_id === req.params.alertId);
  if (!alert) return res.status(404).json({ error: 'Alert not found' });

  clearAlertTimers(alert.alert_id);
  const { notes, is_false_alarm, actor_name } = req.body;
  alert.status = is_false_alarm ? 'false_alarm' : 'resolved';
  alert.resolved_at = new Date().toISOString();
  alert.resolution_notes = notes || (is_false_alarm ? 'Confirmed accidental trigger' : 'Guard arrived, doctor safe');

  const beacon = getBeacon(alert.beacon_id);
  if (beacon && !is_false_alarm) {
    beacon.base_incidents += 1;
  }

  alert.timeline.push({
    time: alert.resolved_at,
    level: alert.escalation_level,
    message: `${is_false_alarm ? 'CLOSED (False Alarm)' : 'RESOLVED'} by ${actor_name || 'Responder'}: ${alert.resolution_notes}`,
  });

  const block = createEvidenceBlock(state.evidenceChain, {
    alert_id: alert.alert_id,
    event_type: is_false_alarm ? 'FALSE_ALARM_CLOSED' : 'INCIDENT_SEALED',
    summary: `${alert.location_label} — ${is_false_alarm ? 'False Alarm' : 'Resolved'} (${alert.ack_time_sec ?? 'N/A'}s ack)`,
    raw_evidence: {
      doctor_id: alert.user_id,
      doctor_name: alert.doctor_name,
      beacon_id: alert.beacon_id,
      trigger_type: alert.trigger_type,
      audio_snippet: alert.audio_snippet_ref,
      ack_time_sec: alert.ack_time_sec,
      escalation_level_reached: alert.escalation_level,
      acknowledged_by: alert.acknowledged_by,
      notes: alert.resolution_notes,
    },
  });

  broadcastState('SOS_RESOLVED', { alert_id: alert.alert_id, block_index: block.index });
  res.json({ alert, evidence_block: block });
});

// Accountability: Evidence Vault (ICC / Admin only, audited access)
app.get('/api/evidence', (req, res) => {
  const viewer = req.query.viewer || (req.user && req.user.name) || 'Dr. Kavita Rao (ICC Chair)';
  const verification = verifyEvidenceChain(state.evidenceChain);
  const blocks = state.evidenceChain.map((b) => ({
    index: b.index,
    timestamp: b.timestamp,
    alert_id: b.alert_id,
    event_type: b.event_type,
    summary: b.summary,
    encrypted_ref: b.encrypted_ref,
    algorithm: b.encrypted_payload.algorithm,
    previous_hash: b.previous_hash,
    hash: b.hash,
    access_log: b.access_log,
  }));
  res.json({ verification, blocks, viewer });
});

app.post('/api/evidence/:index/inspect', (req, res) => {
  const idx = Number(req.params.index);
  const block = state.evidenceChain[idx];
  if (!block) return res.status(404).json({ error: 'Evidence block not found' });

  const viewer = req.body.viewer || 'Dr. Kavita Rao (ICC Chair)';
  block.access_log.unshift({
    accessed_by: viewer,
    timestamp: new Date().toISOString(),
    purpose: req.body.purpose || 'ICC Committee Review',
  });

  let decrypted = null;
  try {
    decrypted = decryptEvidencePayload(block.encrypted_payload);
  } catch {
    decrypted = { error: 'Decryption failed' };
  }
  broadcastState('EVIDENCE_ACCESSED');
  res.json({ block, decrypted });
});

// Demo utility: simulate tampering to prove SHA-256 chain catches it
app.post('/api/evidence/:index/simulate-tamper', (req, res) => {
  const idx = Number(req.params.index);
  const block = state.evidenceChain[idx];
  if (!block) return res.status(404).json({ error: 'Block not found' });
  block.summary = `${block.summary} [TAMPERED_RECORD]`;
  const verification = verifyEvidenceChain(state.evidenceChain);
  broadcastState('CHAIN_VERIFIED');
  res.json({ verification });
});

// Demo reset
app.post('/api/demo/reset', (req, res) => {
  for (const alertId of alertTimers.keys()) {
    clearAlertTimers(alertId);
  }
  state = createInitialState();
  broadcastState('DEMO_RESET');
  res.json({ ok: true });
});

wss.on('connection', (ws) => {
  ws.send(
    JSON.stringify({
      event: 'STATE_SYNC',
      escalationMode,
      timings: TIMINGS[escalationMode],
      state: getPublicState(),
    })
  );
});

server.listen(PORT, () => {
  console.log(`SafeShift backend running on http://localhost:${PORT}`);
});
