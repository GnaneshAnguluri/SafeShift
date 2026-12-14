import React from 'react';

export default function FloorPlanSVG({ data, showHeatmap = false }) {
  const { beacons, users, alerts } = data;
  const guards = users.filter((u) => u.role === 'guard' && u.on_duty);
  const activeAlert = alerts.find((a) => a.status === 'active' || a.status === 'acknowledged');

  let pathLine = null;
  if (activeAlert) {
    const targetBeacon = beacons.find((b) => b.beacon_id === activeAlert.beacon_id);
    const guardId =
      activeAlert.acknowledged_by?.id || activeAlert.nearest_guards?.[0]?.guard_id;
    const guardUser = guards.find((g) => g.id === guardId);
    const guardBeacon = beacons.find((b) => b.beacon_id === guardUser?.current_beacon_id);
    if (targetBeacon && guardBeacon) {
      pathLine = {
        x1: guardBeacon.x,
        y1: guardBeacon.y,
        x2: targetBeacon.x,
        y2: targetBeacon.y,
      };
    }
  }

  return (
    <div style={{ width: '100%', overflowX: 'auto' }}>
      <svg
        viewBox="0 0 760 470"
        style={{
          width: '100%',
          height: 'auto',
          background: '#07101f',
          borderRadius: 12,
          border: '1px solid var(--border)',
        }}
      >
        <defs>
          <radialGradient id="heatHigh" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(225, 29, 72, 0.55)" />
            <stop offset="100%" stopColor="rgba(225, 29, 72, 0)" />
          </radialGradient>
          <radialGradient id="heatMed" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(245, 158, 11, 0.45)" />
            <stop offset="100%" stopColor="rgba(245, 158, 11, 0)" />
          </radialGradient>
        </defs>

        {/* Floor horizontal bands */}
        <rect x="20" y="38" width="720" height="126" rx="8" fill="#0d1b30" stroke="#1e3354" />
        <text x="32" y="56" fill="#64748b" fontSize="11" fontWeight="700">
          FLOOR 2 — ISOLATED NIGHT DUTY WING (BLOCK B)
        </text>

        <rect x="20" y="178" width="720" height="126" rx="8" fill="#0d1b30" stroke="#1e3354" />
        <text x="32" y="196" fill="#64748b" fontSize="11" fontWeight="700">
          FLOOR 1 — ICU &amp; CORRIDOR (BLOCK A / B)
        </text>

        <rect x="20" y="318" width="720" height="126" rx="8" fill="#0d1b30" stroke="#1e3354" />
        <text x="32" y="336" fill="#64748b" fontSize="11" fontWeight="700">
          GROUND &amp; BASEMENT B1 — ER, STAIRWELL &amp; PARKING
        </text>

        {/* Corridor spine */}
        <line x1="180" y1="120" x2="660" y2="120" stroke="#1e3a5f" strokeWidth="4" />
        <line x1="180" y1="260" x2="660" y2="260" stroke="#1e3a5f" strokeWidth="4" />
        <line x1="180" y1="400" x2="660" y2="400" stroke="#1e3a5f" strokeWidth="4" />
        <line x1="450" y1="120" x2="450" y2="400" stroke="#1e3a5f" strokeWidth="4" strokeDasharray="6 4" />

        {/* Heatmap Overlays */}
        {showHeatmap &&
          beacons.map((b) => {
            if (b.risk_level === 'low') return null;
            const r = 38 + b.base_incidents * 7;
            return (
              <circle
                key={`heat-${b.beacon_id}`}
                cx={b.x}
                cy={b.y}
                r={r}
                fill={b.risk_level === 'high' ? 'url(#heatHigh)' : 'url(#heatMed)'}
              />
            );
          })}

        {/* Active Guard -> Doctor Response Path */}
        {pathLine && (
          <line
            x1={pathLine.x1}
            y1={pathLine.y1}
            x2={pathLine.x2}
            y2={pathLine.y2}
            stroke="#14b8a6"
            strokeWidth="3.5"
            strokeDasharray="7 5"
          />
        )}

        {/* Beacon Rooms */}
        {beacons.map((b) => {
          const isSosHere = activeAlert && activeAlert.beacon_id === b.beacon_id;
          const strokeColor = isSosHere
            ? '#e11d48'
            : b.risk_level === 'high'
            ? '#9f1239'
            : '#243b61';

          return (
            <g key={b.beacon_id} transform={`translate(${b.x}, ${b.y})`}>
              {isSosHere && (
                <circle r="34" fill="rgba(225, 29, 72, 0.28)" stroke="#fb7185" strokeWidth="2">
                  <animate attributeName="r" values="22;40;22" dur="1.4s" repeatCount="indefinite" />
                  <animate attributeName="opacity" values="0.9;0.2;0.9" dur="1.4s" repeatCount="indefinite" />
                </circle>
              )}
              <rect
                x="-68"
                y="-26"
                width="136"
                height="52"
                rx="8"
                fill={isSosHere ? '#4c0519' : '#13243e'}
                stroke={strokeColor}
                strokeWidth={isSosHere ? '2.5' : '1.5'}
              />
              <text
                x="0"
                y="-4"
                textAnchor="middle"
                fill="#f8fafc"
                fontSize="11.5"
                fontWeight="700"
              >
                {b.room_name}
              </text>
              <text
                x="0"
                y="13"
                textAnchor="middle"
                fill={isSosHere ? '#fda4af' : '#94a3b8'}
                fontSize="9.5"
                fontFamily="monospace"
              >
                {b.beacon_id} • {b.base_incidents} inc
              </text>
            </g>
          );
        })}

        {/* Guard Pins */}
        {guards.map((g, idx) => {
          const gb = beacons.find((b) => b.beacon_id === g.current_beacon_id);
          if (!gb) return null;
          const offsetX = idx % 2 === 0 ? -52 : 52;
          return (
            <g key={g.id} transform={`translate(${gb.x + offsetX}, ${gb.y + 30})`}>
              <circle r="10" fill="#0d9488" stroke="#ccfbf1" strokeWidth="1.5" />
              <text x="0" y="3.5" textAnchor="middle" fill="#fff" fontSize="9" fontWeight="800">
                G
              </text>
            </g>
          );
        })}

        {/* Legend */}
        <g transform="translate(24, 452)">
          <circle cx="6" cy="0" r="5" fill="#0d9488" />
          <text x="16" y="3" fill="#94a3b8" fontSize="10">On-Duty Guard</text>
          <circle cx="115" cy="0" r="5" fill="#e11d48" />
          <text x="125" y="3" fill="#94a3b8" fontSize="10">Active SOS</text>
          <line x1="205" y1="0" x2="230" y2="0" stroke="#14b8a6" strokeWidth="2.5" strokeDasharray="4 3" />
          <text x="236" y="3" fill="#94a3b8" fontSize="10">Nearest-Guard Path</text>
        </g>
      </svg>
    </div>
  );
}
