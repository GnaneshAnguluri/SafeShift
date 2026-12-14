export const rooms = {
  duty: {name:'Duty Room 3', location:'Block B · Floor 2', floor:2, route:'Use Stairwell B to Floor 2. Turn right at the landing.'},
  hall: {name:'Seminar Hall 1', location:'Block B · Floor 2', floor:2, route:'Use Stairwell B to Floor 2. Turn left at the landing.'},
  ward: {name:'Empty Ward 4', location:'Block B · Floor 2', floor:2, route:'Use Stairwell B to Floor 2 and follow the east corridor.'},
  lobby: {name:'Stairwell B lobby', location:'Block B · Ground floor', floor:0, route:'Follow the main corridor to the staffed Stairwell B lobby.'},
  parking: {name:'Doctors’ parking', location:'Block B · Basement B1', floor:-1, route:'Use Stairwell B from the ground-floor lobby to Basement B1.'},
};
const baselineGuards = {
  primary:{id:'G-101',name:'Rajesh Kumar',username:'guard-rajesh',post:'duty'},
  backup:{id:'G-102',name:'Vikram Singh',username:'guard-vikram',post:'lobby'}
};
export const dispatchTypes = {patrol:'Patrol request',assist:'Security assistance',welfare:'Welfare check'};
export const guardRecords = state => state?.roster ?? baselineGuards;
export const onDutyGuards = state => Object.entries(guardRecords(state)).filter(([,staff])=>!staff.removed);
export const guardName = (state,id) => guardRecords(state)[id]?.name ?? 'Unassigned';
export const guardCanSee = (item,id) => item.assignee===id || item.status==='waiting' &&
  (item.offeredBackup===id || item.level>0&&(item.type==='sos'||item.source==='control'));
export const dutyDoctors = [
  {id:'D-101',name:'Dr. Ananya Sen',department:'OB-GYN',primary:true},
  {id:'D-102',name:'Dr. Maya Rao',department:'Emergency care',room:'hall'},
  {id:'D-103',name:'Dr. Aarav Mehta',department:'Internal medicine',room:'ward'}
];
export const kinds = {sos:'Silent SOS', checkin:'Missed check-in', escort:'Parking escort',...dispatchTypes};
export const statuses = {waiting:'Awaiting acceptance', accepted:'Guard en route', overdue:'Arrival overdue', arrived:'Guard arrived', walking:'Escort in progress', resolved:'Resolved', cancelled:'Cancelled'};
const eta = { duty:{primary:47,backup:62}, hall:{primary:54,backup:62}, ward:{primary:48,backup:57}, lobby:{primary:15,backup:28}, parking:{primary:42,backup:35} };
export function estimate(room,guard,state) {
  const post=guardRecords(state)[guard]?.post;
  if (!post || !Object.hasOwn(rooms,room)) return null;
  return eta[room]?.[guard] ?? (room===post ? 15 : 23+Math.abs(rooms[room].floor-rooms[post].floor)*15);
}
function rankedGuards(state,room,except) {
  return onDutyGuards(state).map(([id])=>id).filter(id=>id!==except)
    .sort((a,b)=>estimate(room,a,state)-estimate(room,b,state));
}
export const criticalZones = ['duty','ward','parking'];
const defaultCoverage = {
  duty: {primary:'primary',backup:'backup'},
  ward: {primary:'primary',backup:'backup'},
  parking: {primary:'backup',backup:null}
};
export function shiftCoverage(state, room) {
  if (!Object.hasOwn(defaultCoverage,room)) return null;
  const configured=state.coverage?.[room] ?? defaultCoverage[room];
  const valid=id=>id && guardRecords(state)[id] && !guardRecords(state)[id].removed;
  const primary=valid(configured.primary)?configured.primary:rankedGuards(state,room)[0]??null;
  return {primary,backup:valid(configured.backup)&&configured.backup!==primary?configured.backup:null};
}
export function suggestedBackup(state, room) {
  const plan=shiftCoverage(state,room);
  if (!plan || !plan.primary) return null;
  return rankedGuards(state,room,plan.primary)[0] ?? null;
}
export const pending = incident => !['resolved','cancelled'].includes(incident.status);
export const thresholds = settings => settings === 'hospital' ? {ack:[30,90,120],arrival:90,checkin:60,backup:30} : {ack:[5,12,20],arrival:12,checkin:8,backup:5};
export const initial = () => ({version:1, sharing:true, room:'duty', signal:'current', confirmedAt:Date.now(), settings:'fast', checkin:null, entries:[], incidents:[], audit:[]});
const event = (incident, now, title, detail) => incident.timeline.push({at:now,title,detail});
const activeOf = (state, type) => state.incidents.find(item => item.type === type && pending(item));

export function createIncident(state,type,now,{target,location,note,timing='hospital',trigger}={}) {
  const directed=target!==undefined;
  if (!directed&&activeOf(state,type)) return false;
  const room=directed?location:type==='escort'?'lobby':state.room;
  const ranked=rankedGuards(state,room);
  const coverage=shiftCoverage(state,room);
  const assigned=directed?target:coverage?.primary??ranked[0]??null;
  const source=directed?'control':'doctor';
  const locationSource=directed?'dispatch':type==='escort'?'pickup':!state.sharing?'unavailable':state.signal;
  const incident={id:`SS-${String(state.incidents.length+1).padStart(4,'0')}`,type,room,source,note,locationSource,confirmedAt:state.confirmedAt,status:'waiting',assignee:locationSource==='unavailable'?null:assigned,started:now,waitingSince:now,firstAccepted:null,acceptedAt:null,arrivedAt:null,closedAt:null,level:0,timing,timeline:[],ackBackupSent:false};
  if (!directed&&incident.assignee&&type==='sos') incident.offeredBackup=coverage?coverage.backup:ranked.find(id=>id!==assigned);
  const detail=directed?guardName(state,assigned)+' · '+rooms[room].name :
    incident.assignee?`${guardName(state,incident.assignee)} and control room notified${incident.offeredBackup?` · ${guardName(state,incident.offeredBackup)} also available to accept`:''}.` :
    locationSource==='unavailable'?'Control room notified. Location unavailable.':'Control room notified. No guards on duty.';
  if(type==='sos'&&trigger==='power-demo') incident.trigger=trigger;
  event(incident,now,directed?'Control room sent alert':incident.trigger?'Silent SOS · Power button demo':`${kinds[type]} created`,detail);
  state.incidents.unshift(incident);
  return true;
}

function assignGuard(state,item,now,id,title='Control room assigned guard') {
  item.assignee=id;
  item.status='waiting';
  item.waitingSince=now;
  item.acceptedAt=null;
  item.arrivedAt=null;
  item.ackBackupSent=false;
  item.offeredBackup=null;
  item.level=0;
  event(item,now,title,id?guardName(state,id):'Control room needs an on-duty responder.');
}

function editGuardRoster(state,action,id,value,now) {
  const existing=guardRecords(state);
  if (action==='guard-add') {
    const code=typeof value?.code==='string'?value.code.trim().toUpperCase():'';
    const name=typeof value?.name==='string'?value.name.trim():'';
    if (!/^[A-Z][A-Z0-9-]{1,15}$/.test(code)||name.length<2||name.length>60||
      !Object.hasOwn(rooms,value?.post)||Object.values(existing).some(staff=>staff.id===code)||
      onDutyGuards(state).length>=12) return false;
    state.roster={...existing,[code.toLowerCase()]:{id:code,name,post:value.post,username:'guard-'+code.toLowerCase()}};
    return true;
  }
  if (!Object.hasOwn(existing,id)||existing[id].removed) return false;
  state.roster={...existing,[id]:{...existing[id],removed:true}};
  for(const item of state.incidents.filter(pending)){
    if(item.assignee===id) assignGuard(state,item,now,rankedGuards(state,item.room)[0]??null,'Guard removed from duty · alert reassigned');
    else if(item.offeredBackup===id) item.offeredBackup=null;
  }
  return true;
}

export function advance(state, now) {
  let changed = false;
  const timer = state.checkin;
  if (timer && now >= timer.deadline && timer.phase === 'running') {
    timer.phase = 'grace';
    timer.deadline += thresholds(timer.timing).checkin * 1000;
    changed = true;
  }
  if (timer && now >= timer.deadline && timer.phase === 'grace') {
    createIncident(state,'checkin',timer.deadline);
    state.checkin = null;
    changed = true;
  }
  for (const item of state.incidents.filter(pending)) {
    const policy = thresholds(item.timing);
    if (item.status === 'accepted' && now >= item.acceptedAt + policy.arrival * 1000) {
      item.status = 'overdue';
      event(item,item.acceptedAt + policy.arrival * 1000,'Arrival overdue','Control room notified. Backup can be assigned.');
      changed = true;
    }
    if (item.status !== 'waiting') continue;
    if (item.firstAccepted !== null && item.source!=='control') {
      const at = item.waitingSince + policy.backup * 1000;
      if (now >= at && !item.ackBackupSent) {
        item.ackBackupSent = true;
        if(item.type==='sos') item.level=Math.max(1,item.level);
        event(item,at,'Backup acknowledgement overdue',item.type==='sos'?'Alert sent to all on-duty guards in simulation.':'Control room notified again.');
        changed = true;
      }
      continue;
    }
    const steps = item.type === 'sos' ? [
      ['Security head notified','Alert sent to all on-duty guards in simulation.'],
      ['Administrator and trusted contacts notified','SMS and call logged in simulation.'],
      ['112 dispatch simulated','A simulated dispatch record was created.'],
    ] : item.source==='control' ? [
      ['Alert escalated to all on-duty guards','No acceptance in 30 seconds. Security head and on-duty guards notified in simulation.'],
      ['Control room follow-up','Request is still awaiting acceptance.']
    ] : [['Control room follow-up','Request is still awaiting acceptance.']];
    for (let index = item.level; index < steps.length; index++) {
      const at = item.waitingSince + policy.ack[index] * 1000;
      if (now < at) break;
      event(item,at,...steps[index]);
      item.level++;
      changed = true;
    }
  }
  return changed;
}

export function act(state, command, now = Date.now()) {
  advance(state,now);
  const {action,value,id,role,guard} = command;
  const item = state.incidents.find(incident => incident.id === id);
  if (role === 'doctor') {
    switch (action) {
      case 'share': state.sharing = !state.sharing; return true;
      case 'room':
        if (!rooms[value]) return false;
        state.room = value; state.signal = 'current'; state.confirmedAt = now; return true;
      case 'signal': state.signal = state.signal === 'current' ? 'last known' : 'current'; if (state.signal === 'current') state.confirmedAt = now; return true;
      case 'entry': state.entries.unshift({room:state.room,at:now}); return true;
      case 'sos': return createIncident(state,action,now,{trigger:value});
      case 'escort': return createIncident(state,action,now);
      case 'checkin':
        if (state.checkin || activeOf(state,'checkin') || ![10,30,60,900].includes(value)) return false;
        state.checkin = {phase:'running',deadline:now+value*1000,timing:state.settings}; return true;
      case 'confirm': if (!state.checkin) return false; state.checkin = null; return true;
      case 'cancel':
        if (item?.source==='control' || item?.type !== 'sos' || item.status !== 'waiting' || item.firstAccepted !== null || now-item.started > 5000) return false;
        close(item,now,'cancelled','Accidental trigger'); return true;
      case 'update-room':
        if (!item || item.source==='control' || !pending(item) || item.type === 'escort' || !rooms[value]) return false;
        item.room=value; item.locationSource='manual'; item.confirmedAt=now;
        event(item,now,'Room confirmed manually',rooms[value].name); return true;
    }
  }
  if (role==='guard' && item && guardRecords(state)[guard] && !guardRecords(state)[guard].removed) {
    if(action==='accept' && item.status==='waiting' && guardCanSee(item,guard)) {
      item.firstAccepted ??= now; item.acceptedAt = now; item.assignee = guard; item.status = 'accepted'; item.offeredBackup = null;
      event(item,now,'Guard accepted',guardName(state,guard)); return true;
    }
    if (item.assignee !== guard) return false;
    if (action === 'arrive' && ['accepted','overdue'].includes(item.status)) {
      item.arrivedAt = now; item.status = 'arrived';
      event(item,now,'Guard arrived',guardName(state,guard)); return true;
    }
    if (action === 'walk' && item.type === 'escort' && item.status === 'arrived') {
      item.status = 'walking'; event(item,now,'Escort started','From Stairwell B lobby to Doctors’ parking.'); return true;
    }
    if (action === 'resolve' && (item.type === 'escort' ? item.status === 'walking' : item.status === 'arrived')) {
      close(item,now,'resolved',value || (item.type === 'escort' ? 'Escort completed' : 'Response completed')); return true;
    }
  }
  if (role==='control' && ['guard-add','guard-remove'].includes(action)) return editGuardRoster(state,action,id,value,now);
  if (role==='control' && action==='send-alert') {
    if (!Object.hasOwn(dispatchTypes,value?.type)||!Object.hasOwn(rooms,value?.room)||
      !Object.hasOwn(guardRecords(state),value?.target)||guardRecords(state)[value.target].removed||
      typeof value.note!=='string'||value.note.length>240) return false;
    return createIncident(state,value.type,now,{target:value.target,location:value.room,note:value.note.trim()});
  }
  if (role === 'control' && action === 'coverage-backup') {
    const plan=shiftCoverage(state,id);
    if (!plan || value!==null && (!onDutyGuards(state).some(([id])=>id===value) || value===plan.primary)) return false;
    if (plan.backup===value) return false;
    state.coverage ??= {};
    state.coverage[id]={...plan,backup:value};
    return true;
  }
  if (role==='control' && item && pending(item) && (action==='assign-specific' || action==='reassign')) {
    if (!['waiting','overdue'].includes(item.status)) return false;
    const next=action==='assign-specific'?value:rankedGuards(state,item.room,item.assignee)[0];
    if (!next||next===item.assignee||!onDutyGuards(state).some(([id])=>id===next)) return false;
    assignGuard(state,item,now,next);
    return true;
  }
  if (role === 'review' && action === 'inspect' && item && !pending(item)) {
    state.audit.unshift({id:item.id,at:now}); return true;
  }
  return false;
}

function close(item,now,status,detail) {
  item.status = status;
  item.closedAt = now;
  event(item,now,status === 'resolved' ? 'Incident closed' : 'Alert cancelled',detail);
}

export async function seal(state, sha256) {
  const sealed = new Map((state.seals || []).map(entry => [entry.id,entry]));
  let previous = '0'.repeat(64);
  const results = [];
  const items = state.incidents.filter(item => !pending(item)).sort((a,b) => a.closedAt-b.closedAt || a.id.localeCompare(b.id));
  for (const item of items) {
    const record = JSON.stringify({id:item.id,type:item.type,room:item.room,started:item.started,status:item.status,closedAt:item.closedAt,timeline:item.timeline,...(item.source==='control'?{source:item.source,note:item.note}:{}),...(item.trigger?{trigger:item.trigger}:{})});
    const hash = await sha256(previous+record);
    const original = sealed.get(item.id);
    results.push({id:item.id,previous,hash:original?.hash ?? hash,valid:!original || original.hash === hash && original.previous === previous});
    previous = original?.hash ?? hash;
  }
  return results;
}
