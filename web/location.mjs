const scope = {watch:null,enabled:false,creating:false,uploading:false,session:null,fix:null,sentAt:0,sentFix:null,viewer:null,reading:false,viewerData:null,trail:[],viewerState:'',status:'',generation:0,revocations:[]};
const recipientLabels={control:'Control Room',guard:'Guard'};
const links = {guard:'',control:''};
const escape = value => String(value ?? '').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const displayTime = timestamp=>new Date(timestamp).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'});
const sharePath=id=>'/api/location/'+id;
let repaint=()=>{};
let payload=()=>({room:'',incident:'',name:'',allow:true});
let lastView='';
let fixRequest=null;
let lastFixAttempt=0;
const endpoint=(path,init)=>fetch(path,{signal:AbortSignal.timeout(8000),cache:'no-store',...init});
let locationSession=null;
export function setLocationSession(token) {locationSession=token;}
function headers(shareToken) {
  const result={'Content-Type':'application/json'};
  if(locationSession) result.Authorization='Bearer '+locationSession+(shareToken?'.'+shareToken:'');
  return result;
}
const smsDialog=()=>document.querySelector('#location-dialog');

export function locationRole(hash) {
  const match=/^(guard|control):([0-9a-f]{32}):([0-9a-f]{64})$/.exec(hash);
  if (!match) return hash.split(':')[0];
  if (!scope.viewer||scope.viewer.token!==match[3]) {
    scope.viewer={id:match[2],token:match[3]};
    scope.viewerData=null;
    scope.trail=[];
    scope.viewerState='Connecting to shared trace…';
    void pull();
  }
  history.replaceState(null,'','#'+match[1]);
  return match[1];
}

function embedded() {return window.self!==window.top;}

function locationProblem(error,run) {
  if(run!==scope.generation) return;
  if(error.code===1) {
    void stop(true);
    scope.status=embedded()?'Location is blocked in this preview. Open SafeShift directly in your browser.':
      'Location permission is blocked. Set this site’s Location permission to Allow and try again.';
  } else if(!scope.fix) {
    scope.status=error.code===3?'No location fix yet. Check device location services or retry outdoors.':
      'Your device could not find its location. Turn on device location services and retry.';
  }
  repaint();
}
function watch(run) {
  if(run!==scope.generation||!scope.enabled||scope.watch!==null) return;
  try {
    scope.watch=navigator.geolocation.watchPosition(position=>acceptFix(position,run),
      error=>locationProblem(error,run),{enableHighAccuracy:true,maximumAge:3000,timeout:12000});
  } catch {locationProblem({code:1},run);}
}
function requestFix(run,{initial=false,precise=false}={}) {
  if(fixRequest||run!==scope.generation) return;
  const current={};
  fixRequest=current;
  lastFixAttempt=Date.now();
  const finish=()=>{
    if(fixRequest===current) fixRequest=null;
    return run===scope.generation&&scope.enabled;
  };
  try {
    navigator.geolocation.getCurrentPosition(position=>{
      if(!finish()) return;
      acceptFix(position,run);
      if(initial) watch(run);
    },error=>{
      if(!finish()) return;
      locationProblem(error,run);
      if(initial&&error.code!==1) watch(run);
    },{enableHighAccuracy:precise,maximumAge:initial?10_000:0,timeout:initial?7000:10_000});
  } catch {
    if(finish()) locationProblem({code:1},run);
  }
}
function start() {
  if(scope.enabled) return;
  const policy=document.permissionsPolicy??document.featurePolicy;
  if(!window.isSecureContext||!navigator.geolocation) {
    scope.status='Device location needs a supported browser and a secure SafeShift page.';repaint();return;
  }
  if(policy?.allowsFeature?.('geolocation')===false) {
    scope.status=embedded()?'Location is blocked in this preview. Open SafeShift directly in your browser.':
      'This page’s browser policy blocks access to device location.';
    repaint();
    return;
  }
  if(!payload().allow) {scope.status='Turn on shift sharing first.';repaint();return;}
  const run=++scope.generation;
  scope.enabled=true;
  scope.fix=null;
  scope.status='Allow location access if prompted. Finding your location…';
  repaint();
  requestFix(run,{initial:true});
}
function acceptFix(position,run) {
  if(run!==scope.generation||!scope.enabled||!Number.isFinite(position.timestamp)||
    position.timestamp<(scope.fix?.capturedAt??0)) return;
  const {latitude,longitude,accuracy}=position.coords;
  if(![latitude,longitude,accuracy].every(Number.isFinite)) return;
  scope.fix={lat:latitude,lng:longitude,accuracy,capturedAt:position.timestamp};
  if(!scope.sentAt) scope.status=navigator.onLine?'Location found. Connecting to SafeShift…':
    'Location found. Waiting for the internet to start sharing.';
  repaint();
  void sync();
}
function refreshFix() {
  const now=Date.now();
  if(fixRequest||!scope.enabled||document.visibilityState==='hidden'||now-lastFixAttempt<12_000||
    scope.fix&&now-scope.fix.capturedAt<20_000) return;
  requestFix(scope.generation,{precise:!!scope.fix});
}

function removeSession() {
  if (scope.session) scope.revocations.push(scope.session);
  scope.session=null;
  scope.sentAt=0;
  scope.sentFix=null;
  links.guard='';
  links.control='';
}
async function stop(preserveMessage=false) {
  if (scope.watch!==null) navigator.geolocation.clearWatch(scope.watch);
  scope.generation++;
  fixRequest=null;
  scope.watch=null;
  scope.enabled=false;
  scope.fix=null;
  removeSession();
  scope.status=preserveMessage?'':'Location sharing stopped on this device.';
  repaint();
  await flushRevocations();
}
async function retryLocation() {
  await stop(true);
  start();
}
export function stopLocation() {return stop();}
export function clearLocationView() {scope.viewer=null;scope.viewerData=null;scope.trail=[];scope.viewerState='';repaint=()=>{};}
async function flushRevocations() {
  const old=scope.revocations[0];
  if (!old || old.revoking || !navigator.onLine) return;
  old.revoking=true;
  try {
    const response=await endpoint(sharePath(old.id),{method:'DELETE',headers:headers(old.doctor)});
    if (response.ok||[404,410].includes(response.status)) scope.revocations.shift();
  } catch {} finally {old.revoking=false;repaint();}
}
async function sync() {
  if (!scope.enabled||!scope.fix||!navigator.onLine) return;
  if (scope.session && Date.now()>=scope.session.expiresAt) {
    void stop(true);
    scope.status='30-minute share ended. Start a new share to continue.';
    repaint();
    return;
  }
  if (Date.now()-scope.fix.capturedAt>120000) return;
  const run=scope.generation;
  if (!scope.session && !scope.creating) {
    scope.creating=true;
    try {
      const response=await endpoint('/api/location',{method:'POST',headers:headers()});
      if (!response.ok) throw new Error(response.status===401?'Sign in again to start GPS sharing.':'GPS sharing could not connect. Use SMS if needed.');
      const session=await response.json();
      if (run!==scope.generation) {scope.revocations.push(session);void flushRevocations();return;}
      scope.session=session;
      for (const role of Object.keys(links)) links[role]=location.origin+'/#'+role+':'+session.id+':'+session[role];
    } catch(error) {
      if(run===scope.generation) scope.status=error.message==='Sign in again to start GPS sharing.'?error.message:'GPS sharing could not connect. Use SMS if needed.';
      repaint();
      return;
    } finally {scope.creating=false;}
  }
  if (scope.uploading||!scope.session||scope.sentFix===scope.fix.capturedAt||Date.now()-scope.sentAt<2500) return;
  scope.uploading=true;
  const session=scope.session;
  const fix=scope.fix;
  try {
    const response=await endpoint(sharePath(session.id),{method:'PUT',headers:headers(session.doctor),body:JSON.stringify(fix)});
    if(!response.ok) {
      if(scope.session===session&&[404,410].includes(response.status)) removeSession();
      throw new Error(response.status===401?'Sign in again to start GPS sharing.':'Latest fix could not sync. Use SMS if needed.');
    }
    if (scope.session!==session) return;
    scope.sentFix=fix.capturedAt;
    scope.sentAt=Date.now();
    scope.status='Latest fix shared.';
  } catch(error) {
    if(scope.session===session) scope.status=error.message==='Sign in again to start GPS sharing.'?error.message:'Latest fix could not sync. Use SMS if needed.';
  } finally {scope.uploading=false;repaint();}
}

async function pull() {
  const viewer=scope.viewer;
  if (!viewer||scope.reading||!navigator.onLine) return;
  scope.reading=true;
  try {
    const response=await endpoint(sharePath(viewer.id),{headers:headers(viewer.token)});
    if (scope.viewer!==viewer) return;
    if ([401,403,404,410].includes(response.status)) {
      scope.viewer=null; scope.viewerData=null;scope.trail=[];scope.viewerState='Sharing ended or the link has expired.';return;
    }
    if (!response.ok) throw new Error('Could not fetch');
    scope.viewerData=await response.json();
    const fix=scope.viewerData.fix;
    if (fix&&scope.trail.at(-1)?.capturedAt!==fix.capturedAt) scope.trail=[...scope.trail,fix].slice(-12);
    if (!fix) scope.trail=[];
    scope.viewerState=scope.viewerData.fix?'':'Waiting for a recent doctor location fix.';
  } catch {if(scope.viewer===viewer) scope.viewerState='Could not refresh. Displaying the last received fix if available.';}
  finally {scope.reading=false;repaint();}
}
const coords = fix => fix.lat.toFixed(5)+', '+fix.lng.toFixed(5);
function fixCard(fix) {
  if (!fix) return '';
  const stale=Date.now()-fix.capturedAt>25_000;
  return `<div class="gps-fix"><div><strong>${coords(fix)}</strong><p>${stale?'Last known fix':'Latest fix'} · ±${Math.round(fix.accuracy)} m · ${displayTime(fix.capturedAt)}</p></div><a class="button small" href="https://www.openstreetmap.org/?mlat=${fix.lat}&amp;mlon=${fix.lng}#map=18/${fix.lat}/${fix.lng}" target="_blank" rel="noopener noreferrer">Open map</a></div>`;
}
function traceMap(fix) {
  const points=scope.trail.length?scope.trail:[fix];
  const eastScale=111_320*Math.max(0.01,Math.cos(fix.lat*Math.PI/180));
  const northScale=111_320;
  const meters=points.map(entry=>({
    x:((entry.lng-fix.lng+540)%360-180)*eastScale,
    y:(entry.lat-fix.lat)*northScale
  }));
  const radius=Math.max(35,fix.accuracy*1.6,...meters.flatMap(point=>[Math.abs(point.x)*1.35,Math.abs(point.y)*1.35]));
  const dots=meters.slice(0,-1).map((point,index)=>`<span class="trace-dot" style="--x:${50+point.x/radius*47}%;--y:${50-point.y/radius*47}%;opacity:${.22+.62*index/Math.max(1,meters.length-1)}" aria-hidden="true"></span>`).join('');
  const uncertainty=Math.max(2,Math.min(58,fix.accuracy/radius*94));
  return `<div class="gps-map" role="img" aria-label="Latest shared doctor position with ${Math.round(fix.accuracy)} meters estimated accuracy and ${Math.max(0,points.length-1)} earlier updates">
    <span class="gps-map-caption">Device GPS trace</span><span class="map-north" aria-hidden="true">N<br>↑</span>
    ${dots}<span class="gps-accuracy" style="--diameter:${uncertainty}%"></span><span class="gps-center"><span aria-hidden="true">✚</span><b>Doctor</b></span><span class="gps-scale">~${Math.round(radius/2)} m</span>
  </div>`;
}
function doctorPanel(allowed) {
  const offline=!navigator.onLine;
  const sharing=!offline&&scope.sentAt&&Date.now()-scope.sentAt<40_000&&!scope.status.includes('could not');
  return `<section class="card gps-card" aria-labelledby="gps-doctor-title"><div class="section-head"><h2 id="gps-doctor-title">Share live GPS</h2><span class="badge ${offline?'amber':sharing?'green':''}">${offline?'Offline':sharing?'Sharing':scope.enabled?'Connecting':'Device GPS'}</span></div>
  <p>Send your latest device location to the Guard and Control Room with separate 30-minute links.</p>
  ${scope.status?`<p class="gps-status">${escape(scope.status)}</p>`:''}
  ${scope.revocations.length?`<p class="gps-status">Online stop confirmation pending. Previous fixes expire automatically.</p>`:''}
  ${scope.enabled?fixCard(scope.fix):''}
  <div class="actions">
    ${scope.enabled?`<button type="button" class="button small" data-gps="stop">Stop sharing</button>${scope.fix?'':'<button type="button" class="button small" data-gps="retry">Retry location</button>'}`:
      allowed?'<button type="button" class="button primary small" data-gps="start">Start GPS sharing</button>':'<button type="button" class="button primary small" data-action="share">Enable shift sharing</button>'}
    ${embedded()?'<a class="button small" href="/" target="_blank" rel="noopener">Open SafeShift directly</a>':''}
    <button type="button" class="button small" data-gps="sms">SMS fallback</button>
  </div>
  ${!allowed?'<p class="note">Turn on shift sharing to enable GPS.</p>':''}
  ${scope.session&&scope.sentAt?`<p class="note">Share expires at ${displayTime(scope.session.expiresAt)}. Anyone who can access this Site and has the link can view the matching role’s trace.</p><div class="actions"><button type="button" class="button small" data-gps="copy" data-recipient="guard">Copy Guard link</button><button type="button" class="button small" data-gps="copy" data-recipient="control">Copy Control Room link</button></div>`:''}
  <p class="note">Keep this page open for updates. Your indoor room remains visible separately.</p></section>`;
}
function receiverPanel(role) {
  const viewer=scope.viewerData?.role===role?scope.viewerData:null;
  const fix=viewer?.fix;
  const usable=fix&&Date.now()-fix.capturedAt<=120_000;
  let description=scope.viewerData&&!viewer?'This trace link is for '+recipientLabels[scope.viewerData.role]+'.':scope.viewerState || (viewer?'Showing the doctor’s latest location.':'Open the location link shared by the doctor to view their GPS here.');
  if (!navigator.onLine&&scope.viewer) description='Offline. Live location updates will resume when the connection returns.';
  else if (viewer&&fix&&!usable) description='The last location fix expired. Waiting for a new update.';
  return `<section class="card gps-card" aria-labelledby="gps-receiver-title"><div class="section-head"><h2 id="gps-receiver-title">Doctor’s live GPS</h2>${usable?`<span class="badge ${Date.now()-fix.capturedAt>25_000?'amber':'green'}">${Date.now()-fix.capturedAt>25_000?'Last known':'GPS received'}</span>`:''}</div><p>${escape(description)}</p>${usable?traceMap(fix)+fixCard(fix):''}${viewer?`<p class="note">Link expires at ${displayTime(viewer.expiresAt)}.</p>`:''}${scope.viewer?`<button type="button" class="button small" data-gps="leave">Leave trace</button>`:''}</section>`;
}

export function updateLocationPanel(role,allowed,context,notify,localize) {
  payload=context;
  repaint=()=>{
    const host=document.querySelector('#live-location');
    if (!host) return;
    const html=role==='doctor'?doctorPanel(allowed):receiverPanel(role);
    if (lastView===html&&host.firstElementChild) return;
    lastView=html;
    const focus=document.activeElement instanceof HTMLElement && host.contains(document.activeElement)?document.activeElement.dataset.gps:null;
    const recipient=focus?document.activeElement.dataset.recipient:null;
    host.innerHTML=html;
    localize?.(host);
    if(focus) [...host.querySelectorAll('button')].find(el=>el.dataset.gps===focus&&el.dataset.recipient===recipient)?.focus({preventScroll:true});
  };
  if(role==='review') repaint=()=>{};
  fireNotice=notify;
  repaint();
}
let fireNotice=()=>{};
function readContacts() {
  try {return JSON.parse(localStorage.getItem('safeshift-sms-contacts')||'{}');} catch {return {};}
}
function prepareSms() {
  const dialog=smsDialog();
  const contacts=readContacts();
  const context=payload();
  const fix=scope.enabled?scope.fix:null;
  const locationText=fix?`\nLast device location: ${coords(fix)} (±${Math.round(fix.accuracy)} m, ${displayTime(fix.capturedAt)}).\nMap: https://www.openstreetmap.org/?mlat=${fix.lat}&mlon=${fix.lng}#map=18/${fix.lat}/${fix.lng}`:'';
  const room=context.allow?context.room:'Room not shared';
  const message=`SafeShift: ${context.name} requests hospital security assistance.\nRoom: ${room}.${context.incident?'\nIncident: '+context.incident+'.':''}${locationText}\nPlease reply or call to confirm.`;
  dialog.innerHTML=`<form id="gps-sms-form"><div class="section-head"><h2 id="gps-dialog-title">SMS fallback</h2><button type="button" class="button small" data-gps="dismiss">Close</button></div><p>Choose one recipient. Your phone opens an editable SMS draft. Cellular SMS service is required.</p>
    <label class="field" for="sms-role">Recipient</label><select id="sms-role" name="recipient"><option value="control">Control Room</option><option value="guard">Assigned / nearest guard</option></select>
    <label class="field" for="sms-number">Recipient’s phone number</label><input id="sms-number" name="number" inputmode="tel" autocomplete="off" type="tel" placeholder="+91…" value="${escape(contacts.control||'')}" required pattern="\\+[1-9][0-9]{7,14}">
    <label class="field" for="sms-content">Message preview</label><textarea id="sms-content" name="message" rows="6" required>${escape(message)}</textarea>
    <label class="remember"><input type="checkbox" name="remember"> Remember this number on this device</label>
    <div class="actions"><button class="button primary" type="submit">Open SMS draft</button><button class="button small" type="button" data-gps="copy-sms">Copy message</button></div><p class="note">Include the country code, with no spaces.</p></form>`;
  if (!dialog.open) dialog.showModal();
}
async function copy(text,notice) {
  try {await navigator.clipboard.writeText(text);fireNotice(notice);}
  catch {
    const dialog=smsDialog();
    if(dialog.open) {document.querySelector('#sms-content')?.select();return;}
    dialog.innerHTML=`<div class="section-head"><h2 id="gps-dialog-title">Copy responder link</h2><button type="button" class="button small" data-gps="dismiss">Close</button></div><input aria-label="Responder link" id="gps-copy-link" value="${escape(text)}" readonly>`;
    dialog.showModal();
    document.querySelector('#gps-copy-link').select();
  }
}
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-gps]');
  if(!button) return;
  switch(button.dataset.gps) {
    case 'start': void start(); break;
    case 'stop': void stop(); break;
    case 'retry': void retryLocation(); break;
    case 'sms': prepareSms();break;
    case 'dismiss': smsDialog().close();break;
    case 'copy': if(links[button.dataset.recipient]) void copy(links[button.dataset.recipient],'Responder link copied.');break;
    case 'copy-sms': void copy(document.querySelector('#sms-content').value,'SMS message copied.');break;
    case 'leave': scope.viewer=null;scope.viewerData=null;scope.trail=[];scope.viewerState='';repaint();break;
  }
});
document.addEventListener('change',event=>{
  if(event.target.id==='sms-role') document.querySelector('#sms-number').value=readContacts()[event.target.value]||'';
});
document.addEventListener('submit',event=>{
  if(event.target.id!=='gps-sms-form') return;
  event.preventDefault();
  const data=new FormData(event.target);
  const phone=String(data.get('number'));
  if(!/^\+[1-9][0-9]{7,14}$/.test(phone)) return;
  if(data.get('remember')) {
    try {localStorage.setItem('safeshift-sms-contacts',JSON.stringify({...readContacts(),[data.get('recipient')]:phone}));} catch {}
  }
  location.href='sms:'+phone+'?body='+encodeURIComponent(String(data.get('message')));
});
for(const event of ['online','offline']) addEventListener(event,()=>{repaint();if(navigator.onLine){void sync();void pull();void flushRevocations();}});
setInterval(()=>{refreshFix();void sync();void flushRevocations();repaint();},3000);
setInterval(()=>{if(scope.viewer) void pull();},4000);
