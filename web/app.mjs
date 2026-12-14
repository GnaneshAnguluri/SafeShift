import {tr, translateDOM} from './i18n.mjs';
import {campusMap, updateCampusMaps} from './campus-map.mjs';
import {locationRole, updateLocationPanel, stopLocation, clearLocationView, setLocationSession} from './location.mjs';
import {rooms,guardRecords,guardName,onDutyGuards,guardCanSee,dutyDoctors,dispatchTypes,kinds,statuses,estimate,pending,thresholds,initial,seal,criticalZones,shiftCoverage,suggestedBackup} from './engine.mjs';

const profiles = {
  doctor: {title:'Doctor', name:'Dr. Ananya Sen', subtitle:'OB-GYN resident · Night duty', icon:'✚'},
  guard: {title:'Security Guard', name:'Security response', subtitle:'Review incoming requests and report arrival.', icon:'◈'},
  control: {title:'Control Room', name:'Control room', subtitle:'Monitor incidents across the hospital and coordinate response.', icon:'▤'},
  review: {title:'Evidence Reviewer', name:'Evidence vault', subtitle:'Verify closed incident records and review access history.', icon:'◇'}
};
const main = document.querySelector('#main');
const dialog = document.querySelector('#dialog');
const announcement = document.querySelector('#announcement');
let state = initial();
let session = null;
const tokenKey='safeshift-console-session';
let apiToken=null;
try {apiToken=sessionStorage.getItem(tokenKey);} catch {}
setLocationSession(apiToken);
function rememberToken(token) {
  apiToken=token;
  setLocationSession(token);
  try {
    if(token) sessionStorage.setItem(tokenKey,token);
    else sessionStorage.removeItem(tokenKey);
  } catch {}
}
let role = null;
let language = 'en';
let revision = -1;
let refreshing = false;
let submitting = false;
let generation = 0;
const entry = document.querySelector('#entry');
const workspace = document.querySelector('#workspace');
const loginStatus = document.querySelector('#login-status');
let guard = 'primary';
let tab = 'monitor';
let floor = 2;
let selected = null;
let mapGuard = null;
let verification = null;
let inspecting = null;
let viewHash = '';
let toastTimer;
const powerWindow=3000;
let powerCount=0;
let powerStarted=0;
let powerTimer;
let powerSending=false;

function translateWorkspace(element) {
  translateDOM(element,language);
}
function translate(text) {return tr(text,language);}
async function api(path,body) {
  const headers=new Headers();
  if(apiToken) headers.set('Authorization','Bearer '+apiToken);
  const options={headers,cache:'no-store',signal:AbortSignal.timeout(8000)};
  if(body!==undefined) {
    headers.set('Content-Type','application/json');
    Object.assign(options,{method:'POST',body:JSON.stringify(body)});
  }
  const response=await fetch('/api/'+path,options);
  return {status:response.status,...await response.json()};
}
function applySnapshot(payload) {
  if (!payload.state || payload.revision<revision) return;
  revision=payload.revision;
  if(role==='doctor'&&state.sharing&&!payload.state.sharing) void stopLocation();
  state=payload.state;
}
function preferredLanguage() {
  if(!['guard','control'].includes(role)) return 'en';
  try {const saved=localStorage.getItem('safeshift-language-'+role);if(['hi','hinglish'].includes(saved)) return saved;} catch {}
  return 'en';
}
function establish(account) {
  generation++;
  session=account;
  role=account.role;
  guard=account.guard||'primary';
  language=preferredLanguage();
  revision=-1;
  state=initial();
  viewHash='';
  document.documentElement.lang=language==='hi'?'hi':language==='hinglish'?'hi-Latn':'en';
  document.querySelector('#language').value=language;
  document.querySelector('#language-field').hidden=!['guard','control'].includes(role);
  document.querySelector('#scenario-button').hidden=role!=='control';
  entry.hidden=true;
  workspace.hidden=false;
  document.body.classList.add('signed-in');
  main.innerHTML='<p role="status">'+translate('Loading your workspace…')+'</p>';
  route();
  void refresh(true);
}
function showLogin(message='') {
  if(role==='doctor') void stopLocation();
  generation++;
  resetPowerDemo();
  rememberToken(null);
  session=null;
  role=null;
  revision=-1;
  state=initial();
  viewHash='';
  tab='monitor';
  selected=null;
  mapGuard=null;
  verification=null;
  inspecting=null;
  workspace.hidden=true;
  entry.hidden=false;
  document.body.classList.remove('signed-in');
  document.documentElement.lang='en';
  main.textContent='';
  clearLocationView();
  loginStatus.textContent=message;
}
function route() {
  if(!session) return;
  const hash=location.hash.slice(1);
  const roleHint=hash.split(':')[0];
  if(roleHint===role && hash.includes(':')) locationRole(hash);
  else if(hash!=='main') history.replaceState(null,'','#'+role);
  if(revision>=0) render();
}
async function refresh(force=false) {
  if(!session||refreshing) return;
  refreshing=true;
  const run=generation;
  try {
    const result=await api('console');
    if(run!==generation) return;
    if(result.status===401) return showLogin('Your session ended. Sign in again.');
    if(!result.state) throw new Error('Console unavailable');
    if(result.account?.id!==session.id){showLogin('The workspace changed in another tab. Sign in again.');return;}
    applySnapshot(result);
    render();
  } catch {
    if(run===generation && force) main.innerHTML='<p role="status">'+translate('Workspace unavailable. Reconnecting…')+'</p>';
  } finally {refreshing=false;}
}
async function signOut() {
  if(!session) return;
  try {
    if(role==='doctor') await stopLocation();
    const result=await api('logout',{});
    if(![200,401].includes(result.status)) throw new Error();
    history.replaceState(null,'',location.pathname);
    showLogin('Signed out.');
  } catch {announce('Sign out could not connect. Try again.');}
}
async function initSession() {
  try {
    const result=await api('session');
    if(result.account) establish(result.account);
    else showLogin();
  } catch {showLogin('Could not check the session. Try signing in.');}
}
function announce(message) {
  message = translate(message);
  announcement.textContent = message;
  clearTimeout(toastTimer);
  const existing = document.querySelector('.toast');
  existing?.remove();
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  document.body.append(toast);
  toastTimer = setTimeout(() => toast.remove(),3000);
}
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const time = timestamp => new Date(timestamp).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'});
const elapsed = (start,end) => Math.max(0,Math.round((end-start)/1000));
const timers = (deadline) => `<span data-countdown="${deadline}">${Math.max(0,Math.ceil((deadline-Date.now())/1000))}s</span>`;
const badge = (text, tone='') => `<span class="badge ${tone}">${esc(text)}</span>`;
const button = (action,label,options={}) => `<button type="button" class="button ${options.className ?? ''}" data-action="${action}"${options.id ? ` data-id="${options.id}"` : ''}${options.value !== undefined ? ` data-value="${esc(options.value)}"` : ''}>${label}</button>`;
const statusBadge = item => badge(statuses[item.status],item.status==='overdue'?'danger':item.status==='waiting'?'amber':['arrived','resolved','walking'].includes(item.status)?'green':'');
const roomLabel = item => item.locationSource === 'unavailable' ? 'Location unavailable' : rooms[item.room].name;
const placeLabel = item => item.locationSource === 'unavailable' ? 'Request a room update' : rooms[item.room].location;
const active = () => state.incidents.filter(pending);
const zoneOptions = current => Object.entries(rooms).map(([id,room]) => `<option value="${id}"${current === id ? ' selected' : ''}>${room.name} · ${room.location}</option>`).join('');
const heading = (name,subtitle,extra='') => `<div class="page-title"><div><h1>${name}</h1><p>${subtitle}</p></div>${extra}</div>`;
const empty = (name,detail) => `<div class="empty"><span aria-hidden="true">◎</span><strong>${name}</strong><p>${detail}</p></div>`;
const icon = (symbol, tone='') => `<span class="tile-icon ${tone}" aria-hidden="true">${symbol}</span>`;

function render() {
  if(!session || revision<0) return;
  const next = JSON.stringify({state,role,guard,language,tab,floor,selected,mapGuard,verification,inspecting});
  if (next === viewHash) { renderCountdowns(); return; }
  viewHash = next;
  document.querySelector('#roles').innerHTML = `<a class="role-link current" href="#main" aria-current="page"><span aria-hidden="true">${profiles[role].icon}</span>${profiles[role].title}</a>`;
  document.querySelector('#breadcrumb').textContent = profiles[role].title + ' workspace';
  translateWorkspace(workspace);
  const focus = document.activeElement;
  const focusKey = focus && main.contains(focus) ? [focus.dataset.action,focus.dataset.id,focus.dataset.value,focus.id] : null;
  const floorPlanOpen = main.querySelector('.floor-detail')?.open;
  main.innerHTML = ({doctor:doctorView,guard:guardView,control:controlView,review:reviewView}[role])();
  const floorPlan = main.querySelector('.floor-detail');
  if (floorPlan && floorPlanOpen) floorPlan.open = true;
  if (focusKey?.some(Boolean)) {
    [...main.querySelectorAll('button, select')].find(el => [el.dataset.action,el.dataset.id,el.dataset.value,el.id].every((part,index) => part===focusKey[index]))?.focus({preventScroll:true});
  }
  const gpsContext = () => ({name:profiles.doctor.name,allow:state.sharing,room:rooms[state.room].name+' · '+rooms[state.room].location,incident:active().find(item=>item.type==='sos')?.id});
  updateLocationPanel(role,state.sharing,gpsContext,announce,translateWorkspace);
  translateWorkspace(main);
  renderCountdowns();
}

function renderCountdowns() {
  const now = Date.now();
  updateCampusMaps(state);
  document.querySelectorAll('[data-countdown]').forEach(el => {el.textContent = `${Math.max(0,Math.ceil((Number(el.dataset.countdown)-now)/1000))}s`;});
  const cancel = document.querySelector('[data-cancel-deadline]');
  if (cancel && now > Number(cancel.dataset.cancelDeadline)) cancel.hidden = true;
}

function mapIncident(items) {
  return items.find(item=>item.type==='sos') || items.find(item=>item.type==='checkin') || items[0];
}

function shiftMapContext(incident) {
  if(incident?.source==='control') return {...shiftMapContext(null),incident};
  const manual = incident?.locationSource==='manual';
  const shared = state.sharing || manual;
  const currentShiftFix = state.sharing && (!incident || incident.type==='escort' ||
    incident.locationSource==='unavailable' || state.confirmedAt > incident.confirmedAt);
  const room = shared ? currentShiftFix ? state.room : incident?.room || state.room : null;
  const usingShiftSignal = state.sharing && (currentShiftFix || !manual && room===state.room);
  const lastKnown = shared && (usingShiftSignal ? state.signal==='last known' : incident?.locationSource==='last known');
  return {room,sharing:shared,lastKnown,incident};
}

function doctorView() {
  const current = active();
  const sos = current.find(item=>item.type==='sos');
  const checkin = state.checkin;
  const checkinAlert = current.find(item=>item.type==='checkin');
  const escort = current.find(item=>item.type==='escort');
  return heading('Night shift',profiles.doctor.name+' · '+profiles.doctor.subtitle,badge(state.sharing?'Shift sharing on':'Shift sharing off',state.sharing?'green':'')) +
    `<div class="doctor-grid"><div class="stack doctor-primary"><section class="sos-card" aria-labelledby="sos-title"><div class="sos-top"><span class="sos-icon" aria-hidden="true">!</span>${badge(sos?'Alert active':'Emergency action',sos?'danger':'')}</div><h2 id="sos-title">Silent SOS</h2><p>${sos?`Alert ${sos.id} · ${esc(statuses[sos.status])}`:'Quietly alert on-duty hospital security.'}</p>
    ${sos?`<div class="sos-details"><strong>${esc(roomLabel(sos))}</strong><span>${sos.assignee && sos.status!=='waiting' ? esc(guardName(state,sos.assignee))+(sos.status==='accepted'?(sos.locationSource==='unavailable'?' · Room needed':` · Route estimate ~${estimate(sos.room,sos.assignee,state)}s`):''):'Control room monitoring'}</span></div><div class="actions">${button('update-room','Update incident room',{id:sos.id})}<span data-cancel-deadline="${sos.started+5000}" ${sos.status!=='waiting'||sos.firstAccepted!==null?'hidden':''}>${button('cancel','Cancel accidental SOS',{id:sos.id,className:'small'})}</span></div>` : button('sos','Send silent SOS',{className:'emergency'})}
    ${sos ? (sos.trigger==='power-demo'?'<p class="note">Triggered by Power button demo.</p>':'') : powerDemo()}</section>
    <section class="card doctor-tools"><div class="section-head"><div><h2>Shift tools</h2><p>Check in or arrange a parking escort.</p></div></div>
    <div class="tool-row">${icon('◴')}<div><strong>Check-in timer</strong><p>${checkin ? (checkin.phase==='grace'?'Are you okay? · Confirm within ':'Check-in due in ')+timers(checkin.deadline) : checkinAlert ? 'Control room follow-up · '+statuses[checkinAlert.status] : 'Get a prompt after a set time.'}</p></div>${checkin ? button('confirm',checkin.phase==='grace'?'I’m okay':'Check in now',{className:'small primary'}) : checkinAlert ? statusBadge(checkinAlert) : button('checkin-options','Set timer',{className:'small'})}</div>
    <div class="tool-row">${icon('◎')}<div><strong>Parking escort</strong><p>${escort?statuses[escort.status]+' · '+(escort.assignee?esc(guardName(state,escort.assignee)):'Control room'):'Meet your guard at Stairwell B lobby.'}</p></div>${escort?statusBadge(escort):button('escort','Request escort',{className:'small'})}</div></section></div>
    <div class="doctor-map">${campusMap({mode:'doctor',state,...shiftMapContext(mapIncident(current)),selected:mapGuard})}</div>
    <section class="card location-card doctor-room" aria-labelledby="doctor-room-title"><div class="section-head"><h2 id="doctor-room-title">Indoor location</h2> ${badge(state.sharing?(state.signal==='current'?'Demo location':'Last confirmed'):'Sharing off',state.sharing&&state.signal==='current'?'green':'amber')}</div><p class="room-current"><strong>${state.sharing?esc(rooms[state.room].name):'Location sharing off'}</strong></p><p>${state.sharing?esc(rooms[state.room].location):'You can still send an SOS.'}</p>
    ${state.sharing && state.signal!=='current'?`<p class="note">Last confirmed at ${time(state.confirmedAt)}.</p>`:''}
    <label class="field" for="room">Simulated indoor room</label><select id="room">${zoneOptions(state.room)}</select>
    <div class="actions">${button('entry','Log room entry',{className:'small'})}${button('share',state.sharing?'Turn sharing off':'Turn sharing on',{className:'small ghost'})}</div>
    ${state.entries.length?`<p class="note">Last entry · ${esc(rooms[state.entries[0].room].name)} · ${time(state.entries[0].at)}</p>`:''}</section>
    <div id="live-location" class="doctor-gps"></div>
    <section class="card doctor-activity" aria-labelledby="doctor-activity-title"><h2 id="doctor-activity-title">My response activity</h2>${state.incidents.length ?
      `<div class="doctor-activity-list">${state.incidents.slice(0,4).map(item=>`<div class="record"><div><strong>${kinds[item.type]}</strong><p>${item.id} · ${esc(roomLabel(item))}</p></div>${statusBadge(item)}</div>`).join('')}</div>` :
      '<p>No requests yet. Your SOS, check-ins and escorts will appear here.</p>'}</section></div>`;
}

function powerDemo() {
  return `<div class="power-demo"><div><strong>Power button demo</strong><p id="power-help">Press the on-screen button 3 times within 3 seconds.</p></div>
    <div class="power-control"><button type="button" class="button small power-button" data-action="power-demo" aria-describedby="power-help" ${powerSending?'disabled':''}><span aria-hidden="true">⏻</span> Power</button>
      <span id="power-count" class="power-count" role="status">${powerSending?'Sending SOS…':powerCount+' / 3'}</span></div></div>`;
}
function updatePowerDemo() {
  const status=document.querySelector('#power-count');
  const control=document.querySelector('[data-action="power-demo"]');
  if(status) status.textContent=powerSending?'Sending SOS…':powerCount+' / 3';
  if(control) control.disabled=powerSending;
}
function resetPowerDemo() {
  clearTimeout(powerTimer);
  powerCount=0;
  powerStarted=0;
  updatePowerDemo();
}
async function pressPower() {
  if(role!=='doctor'||submitting||powerSending||active().some(item=>item.type==='sos')) return;
  const now=performance.now();
  if(!powerCount||now-powerStarted>=powerWindow) {
    resetPowerDemo();
    powerStarted=now;
    powerTimer=setTimeout(resetPowerDemo,powerWindow);
  }
  powerCount++;
  if(powerCount<3){updatePowerDemo();return;}
  clearTimeout(powerTimer);
  powerSending=true;
  updatePowerDemo();
  try {await doAct('sos',undefined,'power-demo');}
  finally {powerSending=false;resetPowerDemo();}
}

function guardView() {
  const items = active().filter(item=>guardCanSee(item,guard))
    .sort((a,b)=>(a.type==='sos'?0:1)-(b.type==='sos'?0:1));
  const latest = state.incidents.find(item=>item.assignee===guard&&!pending(item));
  const map = campusMap({mode:'guard',state,...shiftMapContext(mapIncident(active())),guard});
  return heading(profiles.guard.name,profiles.guard.subtitle,
    `<span class="staff-chip">${esc(session.name)}</span>`) +
    `<div class="two-column guard-layout"><div class="stack">${items.length?items.map(guardCard).join(''):`<section class="card"><h2>Assigned requests</h2>${empty('No active assignments','New requests will appear here during the demo.')}</section>`}${map}</div><aside class="stack"><div id="live-location"></div><section class="card"><h2>On duty</h2><div class="record"><div><strong>${esc(guardName(state,guard))}</strong><p>${guard==='primary'?'North corridor · Floor 1':rooms[guardRecords(state)[guard]?.post]?.name||'On duty'}</p></div>${badge('Available','green')}</div></section><section class="card"><h2>Latest completed request</h2>${latest?`<div class="record"><div><strong>${latest.id} · ${kinds[latest.type]}</strong><p>${time(latest.closedAt)}</p></div>${statusBadge(latest)}</div>`:empty('No completed requests','Completed assignments are recorded here.')}</section></aside></div>`;
}
function guardCard(item) {
  const next = {waiting:['accept','Accept assignment'],accepted:['arrive','Mark arrived'],overdue:['arrive','Mark arrived'],arrived:item.type==='escort'?['walk','Start escort']:['close-options','Close incident'],walking:['resolve','Complete escort']}[item.status];
  return `<section class="card guard-card ${item.type==='sos'?'urgent':''}"><div class="section-head"><div>${badge(kinds[item.type],item.type==='sos'?'danger':'green')} <span class="note">${item.id}</span></div>${statusBadge(item)}</div><h2>${esc(roomLabel(item))}</h2><p>${esc(placeLabel(item))} · ${item.source==='control'?'From Control Room':profiles.doctor.name}</p>
  ${item.trigger==='power-demo'?'<p class="note">Triggered by Power button demo.</p>':''}
  ${item.note?`<div class="callout"><strong>Dispatch note</strong><span>${esc(item.note)}</span></div>`:''}
  <div class="route-box"><strong>${item.locationSource==='unavailable'?'Location pending':item.status==='walking'?'Escort route':'Indoor route'}</strong><p>${item.locationSource==='unavailable'?'Contact the control room for a confirmed location.':esc(rooms[item.status==='walking'?'parking':item.room].route)}</p>
  ${item.locationSource==='last known'?`<p class="note">Last confirmed at ${time(item.confirmedAt)}.</p>`:''}
  ${item.locationSource!=='unavailable'?badge(`Estimated route · ~${estimate(item.status==='walking'?'parking':item.room,guard,state)}s`):''}</div>
  ${item.source==='control'&&item.status==='waiting'&&!item.level?`<p class="note">Escalates in ${timers(item.waitingSince+30_000)}</p>`:''}
  ${item.status==='accepted'?`<p class="note">Arrival follow-up in ${timers(item.acceptedAt+thresholds(item.timing).arrival*1000)}</p>`:''}
  ${button(next[0],next[1],{id:item.id,className:'primary full'})}</section>`;
}

function controlView() {
  const items = active();
  const picked = items.find(item=>item.id===selected) || mapIncident(items);
  const missed = items.filter(item=>item.status==='overdue').length;
  const closed = state.incidents.filter(item=>item.status==='resolved');
  const gaps = criticalZones.filter(room=>!shiftCoverage(state,room).backup).length;
  const activeBody = tab==='readiness' ? readinessView(gaps) : tab==='risk' ? riskView() : tab==='staff' ? staffView() : null;
  return heading(profiles.control.name,profiles.control.subtitle,button('dispatch-open','Send alert',{className:'primary'})) +
    `<div class="stats"><div class="stat"><span>Active requests</span><strong>${items.length}</strong></div><div class="stat"><span>Arrival overdue</span><strong class="${missed?'red':''}">${missed}</strong></div><div class="stat"><span>Resolved this session</span><strong>${closed.length}</strong></div></div>
    <div class="tabs" aria-label="Control room views">${button('tab','Live incidents',{value:'monitor',className:tab==='monitor'?'selected':''})}${button('tab','On-duty staff',{value:'staff',className:tab==='staff'?'selected':''})}${button('tab','Risk & response',{value:'risk',className:tab==='risk'?'selected':''})}${button('tab','Shift readiness'+(gaps?' · '+gaps+' gap':''),{value:'readiness',className:tab==='readiness'?'selected':''})}</div>
    ${activeBody??`<div class="two-column control-layout"><div class="stack">${campusMap({mode:'control',state,...shiftMapContext(picked),selected:mapGuard})}<details class="card floor-detail"><summary>Hospital floor plan</summary><div class="floor-buttons" aria-label="Select floor">${[[2,'Floor 2'],[0,'Ground floor'],[-1,'Basement']].map(([value,label])=>button('floor',label,{value,className:floor===value?'selected small':'small'})).join('')}</div>
    <div class="floorplan"><div class="floor-rooms">${Object.entries(rooms).filter(([,room])=>room.floor===floor).map(([id,room])=>{const has=items.some(item=>item.room===id&&item.locationSource!=='unavailable'); return `<div class="map-room ${has?'marked':''}"><strong>${room.name}</strong><span>${has?'Active request':room.location}</span></div>`;}).join('')}</div><div class="corridor">Block B · Main corridor</div><div class="map-exit">Stairwell B</div></div></details>
    <section class="card"><h2>Active requests</h2>${items.length?items.map(item=>`<button type="button" class="record record-button ${picked?.id===item.id?'chosen':''}" data-action="select-incident" data-id="${item.id}"><div><strong>${kinds[item.type]} · ${item.id}</strong><p>${esc(roomLabel(item))}</p></div>${statusBadge(item)}</button>`).join(''):empty('No active requests','Open the Doctor workspace to start a scenario.')}</section></div>
    <div class="stack"><div id="live-location"></div><section class="card timeline-card"><h2>Incident timeline</h2>${picked?incidentDetail(picked):empty('No incident selected','Incident updates and escalation steps will appear here.')}</section></div></div>`}`;
}

function staffView() {
  const crew=onDutyGuards(state);
  const doctorCards=dutyDoctors.map(person=>{
    const position=person.primary?(state.sharing?rooms[state.room].name:'Location sharing off'):rooms[person.room].name;
    return `<article class="staff-row"><span class="staff-avatar doctor-avatar" aria-hidden="true">✚</span><div><strong>${person.name}</strong><p>${person.id} · ${person.department}</p><p>${position}</p></div>${badge('On duty','green')}</article>`;
  }).join('');
  const guardCards=crew.map(([id,person])=>{
    const motion=state.guardMotion?.[id];
    const position=motion?.room?rooms[motion.room].name:rooms[person.post].name;
    return `<article class="staff-row"><span class="staff-avatar" aria-hidden="true">${esc(person.id)}</span><div><strong>${esc(person.name)}</strong><p>${esc(person.id)} · ${motion?'Assigned':'On duty'}</p><p>${esc(position)}</p></div><div class="staff-actions">
      ${button('dispatch-open','Send alert',{value:id,className:'small'})}${button('guard-remove-options','Remove',{value:id,className:'small ghost'})}
    </div></article>`;
  }).join('');
  return `<div class="two-column staff-layout"><div class="stack"><section class="card"><div class="section-head"><div><h2>On-duty guards</h2><p>${crew.length} on duty · Moving pins on the shared map</p></div>${button('guard-add-options','Add guard',{className:'primary small'})}</div>
    ${guardCards||empty('No guards on duty','Add a guard to start assigning alerts.')}</section><section class="card"><div class="section-head"><div><h2>On-duty doctors</h2><p>Indoor simulation · current shift</p></div></div>${doctorCards}</section></div>
    ${campusMap({mode:'control',state,...shiftMapContext(mapIncident(active()))})}</div>`;
}
function staffOptions(selectedId,exclude=null) {
  return onDutyGuards(state).filter(([id])=>id!==exclude).map(([id,person])=>`<option value="${esc(id)}" ${id===selectedId?'selected':''}>${esc(person.name)} · ${esc(person.id)}</option>`).join('');
}
function showDispatch(prefill) {
  const options=staffOptions(prefill);
  if(!options){announce('Add an on-duty guard first.');return;}
  modal('Send alert to a guard',`<p>Only the selected guard receives the initial alert. The alert escalates if they do not accept within 30 seconds.</p>
    <form id="dispatch-form">
      <label class="field" for="dispatch-target">On-duty guard</label><select id="dispatch-target" name="target" required>${options}</select>
      <label class="field" for="dispatch-type">Alert type</label><select id="dispatch-type" name="type" required>${Object.entries(dispatchTypes).map(([type,label])=>`<option value="${type}">${label}</option>`).join('')}</select>
      <label class="field" for="dispatch-room">Destination</label><select id="dispatch-room" name="room" required>${zoneOptions(state.room)}</select>
      <label class="field" for="dispatch-note">Instructions (optional)</label><textarea id="dispatch-note" name="note" maxlength="240" rows="3"></textarea>
      <div class="actions"><button type="submit" class="button primary">Send alert</button></div>
    </form>`);
}
function showGuardAdd() {
  modal('Add on-duty guard',`<p>Use a unique guard ID. The demo sign-in username will be guard- followed by that ID in lowercase.</p><form id="guard-add-form">
    <label class="field" for="crew-id">Guard ID</label><input id="crew-id" name="code" class="field-input" placeholder="G-103" maxlength="16" required>
    <label class="field" for="crew-name">Guard name</label><input id="crew-name" name="name" class="field-input" minlength="2" maxlength="60" required>
    <label class="field" for="crew-post">Starting post</label><select id="crew-post" name="post">${zoneOptions('lobby')}</select>
    <div class="actions"><button class="button primary" type="submit">Add guard</button></div>
  </form>`);
}
function showGuardRemove(id) {
  const person=guardRecords(state)[id];
  if(!person||person.removed) return;
  modal('Remove guard from duty',`<p>${esc(person.name)} · ${esc(person.id)}</p><p>The guard will leave the simulation and their open alerts will be reassigned to an available guard or returned to Control Room.</p>
  <div class="actions">${button('guard-remove','Remove guard',{value:id,className:'primary'})}</div>`);
}
function chooseIncidentGuard(id) {
  const item=state.incidents.find(record=>record.id===id);
  if(!item) return;
  const options=staffOptions(null,item.assignee);
  if(!options){announce('No other on-duty guard is available.');return;}
  modal('Assign guard to incident',`<form id="incident-assign-form" data-incident="${esc(id)}"><p>${esc(id)} · ${esc(kinds[item.type])}</p>
  <label class="field" for="assign-person">On-duty guard</label><select id="assign-person" name="target" required>${options}</select><div class="actions"><button class="button primary" type="submit">Assign guard</button></div></form>`);
}
document.addEventListener('submit',async event=>{
  if(role!=='control'||!['dispatch-form','guard-add-form','incident-assign-form'].includes(event.target.id)) return;
  event.preventDefault();
  const form=event.target;
  const payload=Object.fromEntries(new FormData(form));
  const action={'dispatch-form':'send-alert','guard-add-form':'guard-add','incident-assign-form':'assign-specific'}[form.id];
  if(action==='guard-add'&&!/^[A-Za-z][A-Za-z0-9-]{1,15}$/.test(payload.code.trim())) {
    announce('Enter a 2–16 character guard ID, such as G-103.');return;
  }
  const value=action==='assign-specific'?payload.target:payload;
  if(!await doAct(action,form.dataset.incident,value)) return;
  dialog.close();
  if(action==='send-alert'){selected=state.incidents[0]?.id;tab='monitor';announce('Alert sent.');}
  if(action==='guard-add') announce('Guard added to duty.');
  if(action==='assign-specific') announce('Guard assigned.');
  render();
});

function readinessView(gaps) {
  const covered = criticalZones.length-gaps;
  const rows = criticalZones.map(room=>{
    const plan = shiftCoverage(state,room);
    const suggested = suggestedBackup(state,room);
    const responder=(id,empty)=>id?`<strong>${esc(guardName(state,id))}</strong><small>~${estimate(room,id,state)}s simulated route</small>`:`<strong>${empty}</strong>`;
    return `<article class="coverage-row ${plan.backup?'':'coverage-gap'}"><div class="coverage-zone"><strong>${rooms[room].name}</strong><p>${rooms[room].location}</p></div>
      <div class="coverage-person"><span>Primary</span>${responder(plan.primary,'Unassigned')}</div>
      <div class="coverage-person"><span>Backup</span>${responder(plan.backup,'Unassigned')}</div>
      <div class="coverage-action">${plan.backup?button('clear-coverage','Clear backup',{id:room,className:'small ghost'}):suggested?button('fill-coverage','Assign '+esc(guardName(state,suggested)),{id:room,value:suggested,className:'small primary'}):badge('Staffing required','amber')}</div></article>`;
  }).join('');
  const open = active();
  return `<section class="card readiness-card"><div class="section-head"><div><h2>Night shift readiness</h2><p>Review primary and backup coverage before the demo shift.</p></div>${badge(gaps?`${gaps} coverage gap${gaps===1?'':'s'}`:'Backup coverage complete',gaps?'amber':'green')}</div>
  <div class="coverage-summary"><strong>${covered} of ${criticalZones.length} zones have backup coverage</strong><progress value="${covered}" max="${criticalZones.length}" aria-label="Critical zones with backup coverage"></progress><p class="note">The plan is used for new demo SOS alerts. Active assignments stay in Live incidents.</p></div>
  <div class="coverage-list">${rows}</div></section>
  <section class="card handoff-card"><div class="section-head"><div><h2>Shift handoff</h2><p>Review what the incoming control room needs to follow up.</p></div>${button('handoff','View handoff',{className:'small'})}</div>
  <div class="coverage-handoff"><span><strong>${open.length}</strong> open requests</span><span><strong>${open.filter(item=>item.status==='overdue').length}</strong> overdue arrivals</span><span><strong>${gaps}</strong> backup gaps</span></div></section>`;
}

function handoffText() {
  const date = new Date().toLocaleString();
  const overrides = criticalZones.filter(room=>!shiftCoverage(state,room).backup);
  const open = active();
  return [
    'SafeShift · '+translate('Shift handoff'),
    date,
    '',
    translate('OPEN REQUESTS')+' · '+open.length,
    ...open.map(item=>item.id+' · '+translate(kinds[item.type])+' · '+translate(statuses[item.status])),
    '',
    translate('BACKUP GAPS')+' · '+overrides.length,
    ...overrides.map(room=>translate(rooms[room].name)+' · '+translate(rooms[room].location)),
  ].join('\n');
}

function showHandoff() {
  modal('Shift handoff', `<p>Includes open incident IDs, response stages and missing backup coverage.</p>
    <label class="field" for="handoff-summary">Handoff summary</label><textarea id="handoff-summary" rows="8" readonly>${esc(handoffText())}</textarea>
    <div class="actions">${button('copy-handoff','Copy summary',{className:'primary'})}</div>`);
}

async function copyHandoff() {
  const summary = document.querySelector('#handoff-summary');
  if (!summary) return;
  try {await navigator.clipboard.writeText(summary.value);announce('Shift handoff copied.');}
  catch {summary.select();}
}

function incidentDetail(item) {
  const policy = thresholds(item.timing);
  const limit = item.type==='sos'?3:item.source==='control'?2:1;
  const next = item.source==='control'?(item.level===0?'Escalates to on-duty guards':'Control room follow-up'):item.firstAccepted===null ? !item.level? 'Next escalation': item.level===1?'Admin and contact escalation':'Simulated 112 escalation' : 'Backup acknowledgement follow-up';
  const deadline = item.source==='control'||item.firstAccepted===null ? item.level<limit?item.waitingSince+policy.ack[item.level]*1000:null : !item.ackBackupSent?item.waitingSince+policy.backup*1000:null;
  return `<div class="record"><div><strong>${item.id} · ${kinds[item.type]}</strong><p>${esc(roomLabel(item))} · ${esc(placeLabel(item))}</p></div>${statusBadge(item)}</div>
    <p class="note">Assigned guard · ${esc(guardName(state,item.assignee))}</p>
    ${item.note?`<p class="note">${esc(item.note)}</p>`:''}
    ${item.status==='waiting'&&deadline?`<div class="callout"><strong>${next}</strong><span>${timers(deadline)}</span></div>`:''}
    ${item.status==='accepted'?`<div class="callout"><strong>Arrival follow-up</strong><span>${timers(item.acceptedAt+policy.arrival*1000)}</span></div>`:''}
    ${['waiting','overdue'].includes(item.status)?`<div class="actions">${item.status==='overdue'&&onDutyGuards(state).some(([id])=>id!==item.assignee)?button('reassign','Assign backup guard',{id:item.id,className:'primary'}):''}${button('assign-specific-options',item.assignee?'Choose another guard':'Assign guard',{id:item.id})}</div>`:''}
    ${timeline(item)}`;
}
function timeline(item) {
  return `<ol class="timeline">${item.timeline.map(entry=>`<li><time datetime="${new Date(entry.at).toISOString()}">${time(entry.at)}</time><strong>${esc(entry.title)}</strong><p>${esc(entry.detail)}</p></li>`).join('')}</ol>`;
}
function riskView() {
  return `<div class="two-column"><section class="card"><div class="section-head"><div><h2>Zone activity</h2><p>Counts from this demo session</p></div>${icon('▥')}</div><div class="scroll-table"><table><thead><tr><th>Zone</th><th>SOS</th><th>Missed checks</th><th>Late arrivals</th></tr></thead><tbody>${Object.entries(rooms).map(([id,room])=>{
    const items=state.incidents.filter(item=>item.room===id&&item.locationSource!=='unavailable');
    const counts=[items.filter(item=>item.type==='sos'&&item.status!=='cancelled').length,items.filter(item=>item.type==='checkin').length,items.filter(item=>item.timeline.some(event=>event.title==='Arrival overdue')).length];
    return `<tr><th scope="row">${room.name}</th>${counts.map(count=>`<td class="${count?'hot':''}">${count}</td>`).join('')}</tr>`;
  }).join('')}</tbody></table></div></section><section class="card"><h2>Response times</h2><p>Measured from the initial request.</p>${state.incidents.some(item=>item.firstAccepted!==null)?state.incidents.filter(item=>item.firstAccepted!==null).map(item=>`<div class="record"><div><strong>${item.id}</strong><p>${kinds[item.type]}</p></div><div><div>Accepted · ${elapsed(item.started,item.firstAccepted)}s</div><div>Arrived · ${item.arrivedAt===null?'Pending':elapsed(item.started,item.arrivedAt)+'s'}</div></div></div>`).join(''):empty('No response times yet','Accepting and arriving are measured separately.')}</section></div>`;
}
function reviewView() {
  const records = state.incidents.filter(item=>!pending(item));
  const open = records.find(item=>item.id===inspecting);
  return heading(profiles.review.name,profiles.review.subtitle,badge('Reviewer demo')) +
    `<div class="two-column"><div class="stack"><section class="card"><div class="section-head"><div><h2>Closed incidents</h2><p>SHA-256 audit chain · sample incidents</p></div>${records.length?button('verify','Verify chain',{className:'primary small'}):''}</div>
    ${verification===null?'':verification==='working'?badge('Verifying…'):verification==='error'?badge('Verification unavailable','amber'):badge(verification.every(entry=>entry.valid)?'Chain valid':'Record mismatch detected',verification.every(entry=>entry.valid)?'green':'danger')}
    ${records.length?records.map(item=>`<div class="record"><div><strong>${item.id} · ${kinds[item.type]}</strong><p>${esc(roomLabel(item))} · ${esc(statuses[item.status])}</p>${Array.isArray(verification)&&verification.find(entry=>entry.id===item.id)?`<code>SHA-256 ${verification.find(entry=>entry.id===item.id).hash.slice(0,16)}…</code>`:''}</div>${button('inspect','Inspect',{id:item.id,className:'small'})}</div>`).join(''):empty('No closed incidents','Resolve an incident to review its event record.')}</section>
    ${open?`<section class="card"><h2>${open.id} · Event history</h2>${timeline(open)}</section>`:''}</div>
    <section class="card"><h2>Access history</h2>${state.audit.length?state.audit.map(entry=>`<div class="record"><div><strong>${entry.id} inspected</strong><p>Demo evidence reviewer</p></div><time>${time(entry.at)}</time></div>`).join(''):empty('No inspections yet','Opening a closed record adds an access entry.')}</section></div>`;
}

function modal(title,content) {
  dialog.innerHTML = `<div class="section-head"><h2 id="dialog-title">${title}</h2>${button('dismiss','Close',{className:'small ghost'})}</div>${content}`;
  translateWorkspace(dialog);
  if (!dialog.open) dialog.showModal();
}
function scenarios() {
  modal('Demo controls',`<p>Use sample data to try a response. Scenarios add a new SOS only if there is no active SOS.</p>
  <label class="field" for="timing">New request timings</label><select id="timing"><option value="fast" ${state.settings==='fast'?'selected':''}>Fast · 5s / 12s / 20s escalation</option><option value="hospital" ${state.settings==='hospital'?'selected':''}>Hospital · 30s / 90s / 120s escalation</option></select>
  <div class="scenario-list"><div><strong>Guard responds</strong><p>Start an SOS in Duty Room 3 and advance it in the Guard workspace.</p>${button('run-respond','Start response demo',{className:'small primary'})}</div>
  <div><strong>Guard doesn’t respond</strong><p>Open Control Room to watch automatic escalation.</p>${button('run-no-ack','Watch escalation',{className:'small'})}</div>
  <div><strong>Guard accepts, arrival is delayed</strong><p>Start with a sample guard accepting. Watch for the arrival timer, then assign backup.</p>${button('run-late','Watch arrival timer',{className:'small'})}</div></div>
  <div class="actions">${button('reset-options','Reset demo session',{className:'small ghost'})}</div>`);
}
async function doAct(action,id,value) {
  if(!session||submitting) return false;
  submitting=true;
  const run=generation;
  try {
    const result=await api('console',{action,id,value,workspaceId:session.id});
    if(run!==generation) return false;
    if(result.status===401){showLogin('Your session ended. Sign in again.');return false;}
    if(!result.state){announce(result.error||'Action unavailable. Try again.');void refresh();return false;}
    applySnapshot(result);
    const feedback={sos:'Demo SOS sent.',escort:'Escort requested.',entry:'Room entry recorded.',share:state.sharing?'Shift sharing enabled.':'Shift sharing paused.',accept:'Assignment accepted.',arrive:'Arrival recorded.',reassign:'Guard assigned.',resolve:'Incident closed.',cancel:'SOS cancelled.',confirm:'Check-in complete.',checkin:'Check-in timer started.','update-room':'Incident room updated.',walk:'Escort started.'};
    if(feedback[action]) announce(feedback[action]);
    return true;
  } catch {if(run===generation) announce('Could not sync this action. Check your connection.');return false;}
  finally {submitting=false;}
}
async function hash(value) {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
}
async function verify() {
  verification='working';
  render();
  try {verification=await seal(state,hash);}
  catch {verification='error';}
  render();
}
async function runDemo(which) {
  if(active().some(item=>item.type==='sos')) {announce('Finish the current SOS or reset the demo first.');return;}
  if(!await doAct(which)) return;
  selected=state.incidents[0]?.id;
  floor=2;
  tab='monitor';
  dialog.close();
  announce('Scenario started.');
}
document.addEventListener('click', async event => {
  const demoChoice=event.target.closest('[data-demo-account]');
  if(demoChoice){document.querySelector('#username').value=demoChoice.dataset.demoAccount;document.querySelector('#password').value='SafeShiftDemo26!';loginStatus.textContent='Demo account selected. Sign in to continue.';document.querySelector('#sign-in').focus();return;}
  if(!session) return;
  const target = event.target.closest('button[data-action]');
  if (!target) return;
  const {action,id,value} = target.dataset;
  switch (action) {
    case 'dispatch-open': if(role==='control') showDispatch(value); break;
    case 'guard-add-options': if(role==='control') showGuardAdd(); break;
    case 'guard-remove-options': if(role==='control') showGuardRemove(value); break;
    case 'guard-remove': if(role==='control'&&await doAct('guard-remove',value)){dialog.close();announce('Guard removed from duty.');} break;
    case 'assign-specific-options': if(role==='control') chooseIncidentGuard(id); break;
    case 'power-demo': await pressPower(); break;
    case 'logout': await signOut(); return;
    case 'scenario': if(role==='control') scenarios(); break;
    case 'dismiss': dialog.close(); break;
    case 'reset-options': modal('Reset demo session?',`<p>This clears the shared demo alerts, room entries and review history.</p>${button('reset','Reset sample data',{className:'primary'})}`); break;
    case 'reset':
      if(await doAct('reset')) {dialog.close(); selected=null; mapGuard=null; floor=2; tab='monitor'; verification=null; inspecting=null;announce('Demo reset.');} break;
    case 'run-respond':
    case 'run-no-ack':
    case 'run-late': await runDemo(action); break;
    case 'tab': tab=value; break;
    case 'fill-coverage':
    case 'clear-coverage':
      if (await doAct('coverage-backup',id,action==='fill-coverage'?value:null)) announce(action==='fill-coverage'?'Backup assigned.':'Backup cleared.');
      break;
    case 'handoff': showHandoff(); break;
    case 'copy-handoff': void copyHandoff(); break;
    case 'floor': floor=Number(value); break;
    case 'map-guard': if (Object.hasOwn(guardRecords(state),value)) mapGuard=value; break;
    case 'select-incident': selected=id; {
      const item=state.incidents.find(candidate=>candidate.id===id);
      if (item?.locationSource!=='unavailable' && item) floor=rooms[item.room].floor;
    } break;
    case 'checkin-options':
      modal('Set check-in timer',`<p>SafeShift will ask if you’re okay when the timer ends.</p><div class="actions">${[10,30,60,900].map((duration,index)=>button('checkin',['10 seconds','30 seconds','1 minute','15 minutes'][index],{value:duration,className:index===0?'primary':''})).join('')}</div>`); break;
    case 'close-options':
      modal('Close incident',`<label class="field" for="close-note">Closure note</label><textarea id="close-note" maxlength="240" rows="3" placeholder="Response completed"></textarea><div class="actions">${button('resolve','Close incident',{id,className:'primary'})}</div>`); break;
    case 'verify': void verify(); return;
    case 'inspect': if (await doAct(action,id)) inspecting=id; break;
    case 'update-room':
      modal('Update incident room',`<label class="field" for="incident-room">Confirm current room</label><select id="incident-room">${zoneOptions(state.room)}</select><div class="actions">${button('save-room','Send room update',{id,className:'primary'})}</div>`); break;
    case 'save-room':
      if (await doAct('update-room',id,document.querySelector('#incident-room').value)) dialog.close(); break;
    case 'checkin':
      if (await doAct(action,id,Number(value))) dialog.close(); break;
    case 'resolve':
      if (await doAct(action,id,document.querySelector('#close-note')?.value.trim())&&dialog.open) dialog.close(); break;
    default: await doAct(action,id,value);
  }
  render();
});
document.addEventListener('change', async event => {
  if(!session) return;
  const {id,value}=event.target;
  if(id==='room') await doAct('room',undefined,value);
  if(id==='timing') await doAct('set-timing',undefined,value);
  if(id==='language'&&['en','hi','hinglish'].includes(value)){
    language=value;
    try {localStorage.setItem('safeshift-language-'+role,value);} catch {}
    document.documentElement.lang=value==='hi'?'hi':value==='hinglish'?'hi-Latn':'en';
    if(dialog.open) translateWorkspace(dialog);
  }
  render();
});
document.querySelector('#login-form').addEventListener('submit', async event=>{
  event.preventDefault();
  const data=new FormData(event.target);
  const button=document.querySelector('#sign-in');
  if(button.disabled) return;
  button.disabled=true;
  loginStatus.textContent='Signing in…';
  try {
    const result=await api('login',{username:data.get('username'),password:data.get('password')});
    if(result.account&&result.token){rememberToken(result.token);event.target.reset();establish(result.account);}
    else loginStatus.textContent=result.error||'Could not sign in.';
  } catch {loginStatus.textContent='Could not connect. Try again.';}
  finally {button.disabled=false;}
});
document.addEventListener('keydown',event=>{
  if(event.repeat&&event.target.closest?.('[data-action="power-demo"]')&&['Enter',' '].includes(event.key)) event.preventDefault();
});
document.addEventListener('visibilitychange',()=>{if(document.hidden) resetPowerDemo();});
addEventListener('hashchange',route);
addEventListener('online',()=>void refresh(true));
setInterval(()=>{if(session){renderCountdowns();}},500);
setInterval(()=>void refresh(),2200);
void initSession();
