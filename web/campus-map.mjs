import {estimate, onDutyGuards, rooms, dutyDoctors} from './engine.mjs';

const zones = {
  duty:{x:78,y:32,caption:'Duty Room 3'},
  hall:{x:28,y:30,caption:'Seminar Hall 1'},
  ward:{x:80,y:70,caption:'Ward 4'},
  lobby:{x:46,y:48,caption:'Stairwell B'},
  parking:{x:28,y:73,caption:'Basement B1'},
};
const mapNames={doctor:'Nearby guards',guard:'Doctor and guard locations',control:'Live response map'};
const esc=value=>String(value??'').replace(/[&<>"']/g,key=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[key]));
const cssPoint=(x,y)=>`--x:${x}%;--y:${y}%`;
const lineStyle=(a,b)=>`--start-x:${a.x}%;--start-y:${a.y}%;--end-x:${b.x}%;--end-y:${b.y}%`;
const line=(a,b)=>`<i class="campus-line active-path" style="${lineStyle(a,b)}" aria-hidden="true"></i>`;
const point=(x,y)=>({x,y});
const seed=id=>Array.from(id).reduce((total,letter)=>(total*31+letter.charCodeAt(0))%1009,0);
const tint=id=>id==='primary'?'primary':id==='backup'?'backup':'crew-'+seed(id)%4;

export function nearbyGuards(room,state) {
  return onDutyGuards(state).sort(([a],[b])=>estimate(room,a,state)-estimate(room,b,state));
}
function postFor(id,staff) {
  if(id==='primary') return {x:22,y:52,label:'North corridor'};
  if(id==='backup') return {x:45,y:73,label:'Stairwell B'};
  const post=zones[staff.post]||zones.lobby;
  return {x:post.x+((seed(id)%5)-2)*2,y:post.y<52?40:62,label:rooms[staff.post]?.name||'Stairwell B'};
}
function pathFor(start,zone) {
  return [start,point(start.x,52),point(zone.x,52),zone];
}
function atFraction(path,fraction) {
  if(fraction>=1) return path.at(-1);
  const lengths=path.slice(1).map((end,index)=>Math.hypot(end.x-path[index].x,end.y-path[index].y));
  let remainder=Math.max(0,fraction)*lengths.reduce((sum,length)=>sum+length,0);
  for(let index=0;index<lengths.length;index++){
    const length=lengths[index];
    if(length&&remainder<length){
      const a=path[index],b=path[index+1],ratio=remainder/length;
      return point(a.x+(b.x-a.x)*ratio,a.y+(b.y-a.y)*ratio);
    }
    remainder-=length;
  }
  return path.at(-1);
}
function doctorPosition(room,now,phase=0,still=false) {
  const zone=zones[room]||zones.duty;
  return point(zone.x+(still?0:Math.sin(now/3200+phase)*1.9),zone.y+(still?0:Math.cos(now/3750+phase)*1.3));
}

export function markerPositions({room,incident,state,lastKnown=false,now=Date.now()}) {
  const zone=zones[room]||zones.duty;
  const states=nearbyGuards(room,state).map(([id,staff],index)=>{
    const own=state?.guardMotion?.[id]||(incident?.assignee===id?incident:null);
    const assigned=incident?.assignee===id;
    const parsedRoom=own?.locationSource==='unavailable'?null:own?.room;
    const destination=own?.type==='escort'?(own.status==='walking'?zones.parking:zones.lobby):zones[parsedRoom]||zone;
    const post=postFor(id,staff);
    const route=pathFor(post,destination);
    const arrival=!!own&&['arrived','walking'].includes(own.status);
    const travel=!!own&&['accepted','overdue'].includes(own.status)&&own.acceptedAt!=null;
    const seconds=estimate(room,id,state);
    const travelSeconds=estimate(parsedRoom||room,id,state);
    const duration=(own?.timing==='fast'?Math.min(travelSeconds,12):travelSeconds)*1000;
    const movement=3*Math.sin(now/1650+seed(id)%11);
    const position=arrival?point(destination.x-4,destination.y+5):travel?
      atFraction(route,Math.min(.95,(now-own.acceptedAt)/duration)):point(post.x+movement,post.y);
    return {id,staff,position,assigned,arrival,travel,seconds,route,post,rank:index+1};
  });
  const doctors=Object.fromEntries(dutyDoctors.filter(person=>!person.primary).map((person,index)=>[person.id,doctorPosition(person.room,now,index+2)]));
  return {doctor:doctorPosition(room,now,0,lastKnown),doctors,states};
}

export function campusMap({mode,room,incident,state,guard,selected,sharing,lastKnown=false}) {
  const doctorVisible=sharing&&!!room;
  const mapRoom=room||incident?.room||'duty';
  const data=markerPositions({room:mapRoom,incident,state,lastKnown});
  const selectedId=mode==='guard'?guard:mode==='doctor'?selected||incident?.assignee||data.states[0]?.id:incident?.assignee||data.states[0]?.id;
  const selectedGuard=data.states.find(entry=>entry.id===selectedId)??data.states[0];
  const fullRoute=doctorVisible||incident?.locationSource==='dispatch'||incident?.type==='escort'?selectedGuard?.route||[]:[];
  const description=mode==='doctor'?`${data.states.length} on-duty guards in the demo area`:
    mode==='control'?'On-duty doctors and guards in one view':'Doctor’s indoor location and all on-duty guards';
  const patrol=data.states.map(entry=>`<span><i class="legend-dot legend-guard ${tint(entry.id)}"></i>${esc(entry.staff.name)}${entry.assigned?' · Assigned':''}</span>`).join('');
  const label=doctorVisible?(lastKnown?'Doctor’s last confirmed position':'Doctor · '+rooms[mapRoom].name):'Doctor location sharing off';
  const otherDoctors=mode==='control'?dutyDoctors.filter(person=>!person.primary):[];
  const otherPins=otherDoctors.map(person=>`<span class="campus-pin doctor-pin staff-doctor-pin" data-marker="${person.id}" style="${cssPoint(data.doctors[person.id].x,data.doctors[person.id].y)}" aria-label="${person.name} · ${rooms[person.room].name}"><span class="pin-face">✚</span><span class="pin-label">${person.id}</span></span>`).join('');
  const doctorNames=otherDoctors.map(person=>`<span><i class="legend-dot legend-doctor"></i>${person.name}</span>`).join('');
  return `<section class="card campus-card" aria-labelledby="campus-title-${mode}">
    <div class="section-head"><div><h2 id="campus-title-${mode}">${mapNames[mode]}</h2><p>${description}</p></div><span class="badge green">Live simulation</span></div>
    <div class="campus-map" data-campus-map data-room="${mapRoom}" data-incident="${incident?.id||''}" data-last-known="${lastKnown}" role="group" aria-label="${mode==='doctor'?'Map of nearby guards':mode==='control'?'Shared map of doctor and guards':'Indoor doctor location map'}">
      <div class="map-caption"><span class="map-status-dot"></span>${doctorVisible?rooms[mapRoom].location:'City General'}</div><div class="map-north" aria-hidden="true">N<br>↑</div>
      <span class="campus-road horizontal"></span><span class="campus-road vertical"></span><span class="campus-road east"></span>
      ${Object.entries(zones).map(([id,zone])=>`<span class="campus-zone zone-${id} ${doctorVisible&&id===mapRoom?'zone-focus':''}" style="${cssPoint(zone.x,zone.y)}" aria-hidden="true">${zone.caption}</span>`).join('')}
      ${fullRoute.slice(1).map((end,index)=>line(fullRoute[index],end)).join('')}
      ${doctorVisible?`<span class="campus-pin doctor-pin" data-marker="doctor" style="${cssPoint(data.doctor.x,data.doctor.y)}" aria-label="${mode==='doctor'?'You':'Doctor'} · ${rooms[mapRoom].name}"><span class="doctor-pulse" aria-hidden="true"></span><span class="pin-face">✚</span><span class="pin-label">${mode==='doctor'?'You':'D-101'}</span></span>`:''}
      ${otherPins}
      ${data.states.map(entry=>`<span class="campus-pin guard-pin ${tint(entry.id)} ${entry.id===selectedGuard?.id?'pin-selected':''}" data-marker="${esc(entry.id)}" style="${cssPoint(entry.position.x,entry.position.y)}" aria-label="${esc(entry.staff.name)} · ${esc(entry.staff.id)}"><span class="pin-face">${esc(entry.staff.name.split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase())}</span><span class="pin-label">${entry.assigned?'Assigned':esc(entry.staff.id)}</span></span>`).join('')}
    </div>
    ${mode==='doctor'?`<div class="map-roster" aria-label="Select guard route">${data.states.map(entry=>`<button type="button" class="map-roster-row ${entry.id===selectedGuard?.id?'roster-selected':''}" data-action="map-guard" data-value="${esc(entry.id)}" aria-pressed="${entry.id===selectedGuard?.id}"><span class="map-avatar ${tint(entry.id)}">${esc(entry.staff.id)}</span><span class="roster-name"><strong>${esc(entry.staff.name)}</strong><small>${entry.assigned?'Assigned · ':entry.rank===1?'Nearest · ':''}${entry.arrival?'On scene':entry.travel?'En route':entry.post.label}</small></span><span class="map-eta">${entry.arrival?'Arrived':'~'+entry.seconds+'s'}</span></button>`).join('')}</div>`:`<div class="map-legend"><span><i class="legend-dot legend-doctor"></i>${label}</span>${doctorNames}${patrol}</div>`}
    ${!data.states.length?'<p class="note">No guards on duty.</p>':''}
    ${!doctorVisible&&mode==='doctor'?'<p class="note">Your indoor marker is hidden while shift sharing is off.</p>':''}
    </section>`;
}

export function updateCampusMaps(state) {
  const now=Date.now();
  for(const element of document.querySelectorAll('[data-campus-map]')){
    const incident=state.incidents.find(item=>item.id===element.dataset.incident);
    const {doctor,doctors,states}=markerPositions({room:element.dataset.room,incident,state,lastKnown:element.dataset.lastKnown==='true',now});
    const positions={doctor,...doctors,...Object.fromEntries(states.map(entry=>[entry.id,entry.position]))};
    for(const marker of element.querySelectorAll('[data-marker]')){
      const pos=positions[marker.dataset.marker];
      if (!pos) continue;
      marker.style.setProperty('--x',pos.x.toFixed(2)+'%');
      marker.style.setProperty('--y',pos.y.toFixed(2)+'%');
    }
  }
}
