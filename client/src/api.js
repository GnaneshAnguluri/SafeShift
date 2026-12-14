import { useEffect, useRef, useState, useCallback } from 'react';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:4000';
const WS_BASE =
  import.meta.env.VITE_WS_URL ||
  API_BASE.replace(/^http/, 'ws');

export async function apiRequest(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Request failed (${res.status})`);
  }
  return res.json();
}

export function useSafeShift() {
  const [data, setData] = useState(null);
  const [escalationMode, setEscalationMode] = useState('fast');
  const [timings, setTimings] = useState({ level2: 5000, level3: 12000, level4: 20000 });
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState(null);
  const wsRef = useRef(null);

  const refreshState = useCallback(async () => {
    try {
      const res = await apiRequest('/api/state');
      setData(res.state);
      setEscalationMode(res.escalationMode);
      setTimings(res.timings);
    } catch (e) {
      console.error('Failed to fetch state:', e);
    }
  }, []);

  useEffect(() => {
    refreshState();
    let reconnectTimer;

    function connect() {
      const ws = new WebSocket(WS_BASE);
      wsRef.current = ws;

      ws.onopen = () => setConnected(true);
      ws.onclose = () => {
        setConnected(false);
        reconnectTimer = setTimeout(connect, 2000);
      };
      ws.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(msg.data);
          if (parsed.state) {
            setData(parsed.state);
            setEscalationMode(parsed.escalationMode);
            setTimings(parsed.timings);
            setLastEvent(parsed.event);
          }
        } catch (e) {
          console.error('WS parse error:', e);
        }
      };
    }

    connect();
    return () => {
      clearTimeout(reconnectTimer);
      if (wsRef.current) wsRef.current.close();
    };
  }, [refreshState]);

  return {
    data,
    escalationMode,
    timings,
    connected,
    lastEvent,
    refreshState,
    actions: {
      updateDoctorStatus: (payload) =>
        apiRequest('/api/doctor/status', { method: 'POST', body: JSON.stringify(payload) }),
      logOccupancy: (payload) =>
        apiRequest('/api/prevention/occupancy', { method: 'POST', body: JSON.stringify(payload) }),
      requestEscort: (payload) =>
        apiRequest('/api/prevention/escort', { method: 'POST', body: JSON.stringify(payload) }),
      updateEscort: (id, payload) =>
        apiRequest(`/api/prevention/escort/${id}/update`, { method: 'POST', body: JSON.stringify(payload) }),
      startCheckIn: (payload) =>
        apiRequest('/api/prevention/checkin', { method: 'POST', body: JSON.stringify(payload) }),
      confirmCheckIn: (id) =>
        apiRequest(`/api/prevention/checkin/${id}/confirm`, { method: 'POST', body: JSON.stringify({}) }),
      triggerSOS: (payload) =>
        apiRequest('/api/sos/trigger', { method: 'POST', body: JSON.stringify(payload) }),
      acknowledgeSOS: (alertId, guardId) =>
        apiRequest(`/api/sos/${alertId}/acknowledge`, {
          method: 'POST',
          body: JSON.stringify({ guard_id: guardId }),
        }),
      resolveSOS: (alertId, payload) =>
        apiRequest(`/api/sos/${alertId}/resolve`, { method: 'POST', body: JSON.stringify(payload) }),
      setMode: (mode) =>
        apiRequest('/api/config/escalation-mode', { method: 'POST', body: JSON.stringify({ mode }) }),
      resetDemo: () => apiRequest('/api/demo/reset', { method: 'POST', body: JSON.stringify({}) }),
      fetchEvidence: () => apiRequest('/api/evidence'),
      inspectEvidence: (index, viewer) =>
        apiRequest(`/api/evidence/${index}/inspect`, {
          method: 'POST',
          body: JSON.stringify({ viewer }),
        }),
      simulateTamper: (index) =>
        apiRequest(`/api/evidence/${index}/simulate-tamper`, { method: 'POST', body: JSON.stringify({}) }),
    },
  };
}
