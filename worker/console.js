const accounts = {
  'doctor':{role:'doctor',name:'Dr. Ananya Sen'},
  'guard-rajesh':{role:'guard',name:'Rajesh Kumar',guard:'primary'},
  'guard-vikram':{role:'guard',name:'Vikram Singh',guard:'backup'},
  'control':{role:'control',name:'Control Room'},
  'review':{role:'review',name:'Evidence Reviewer'}
};
const permitted = {
  doctor:new Set(['share','room','entry','sos','escort','checkin','confirm','cancel','update-room','signal']),
  guard:new Set(['accept','arrive','walk','resolve']),
  control:new Set(['reassign','coverage-backup','set-timing','reset','run-respond','run-no-ack','run-late','guard-add','guard-remove','send-alert','assign-specific']),
  review:new Set(['inspect'])
};
async function consoleAccount(db,id) {
  if (Object.hasOwn(accounts,id)&&accounts[id].role!=='guard') return {id,...accounts[id]};
  if (!id.startsWith('guard-')) return null;
  const row=await db.prepare('SELECT snapshot FROM console_state WHERE id=1').first();
  const roster=row?JSON.parse(row.snapshot):null;
  const record=onDutyGuards(roster).find(([,staff])=>staff.username===id);
  return record?{id,role:'guard',name:record[1].name,guard:record[0]}:null;
}
function authorizationTokens(request) {
  const header=request.headers.get('Authorization')??'';
  const match=/^Bearer ([0-9a-f]{64})(?:\.([0-9a-f]{64}))?$/.exec(header);
  return {session:match?.[1],share:match?.[2]};
}
function sessionDigest(request,token) {
  const siteUser=request.headers.get('oai-authenticated-user-id')??'';
  return digest(token+':'+siteUser);
}
async function sessionAccount(request,db,now) {
  const secret=authorizationTokens(request).session;
  if (!secret || !sessionToken.test(secret)) return null;
  const hash=await sessionDigest(request,secret);
  const row=await db.prepare('SELECT user_id FROM console_sessions WHERE token_hash=? AND expires_at>?').bind(hash,now).first();
  return row?consoleAccount(db,row.user_id):null;
}
async function submitLogin(db,body,now,request) {
  const id=typeof body?.username==='string'?body.username.trim().toLowerCase():'';
  const account=body?.password==='SafeShiftDemo26!'?await consoleAccount(db,id):null;
  if(!account) return json({error:'Incorrect demo username or password, or guard is off duty.'},401);
  const token=random(32);
  const previous=authorizationTokens(request).session;
  const expired=db.prepare('DELETE FROM console_sessions WHERE expires_at<=? OR token_hash=?').bind(now,previous ? await sessionDigest(request,previous) : '');
  const insert=db.prepare('INSERT INTO console_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)')
    .bind(await sessionDigest(request,token),id,now+4*60*60_000);
  await db.batch([expired,insert]);
  return json({account,token});
}
async function readBody(request,limit=4096) {
  const reader=request.body?.getReader();
  if (!reader || !(request.headers.get('Content-Type')||'').startsWith('application/json')) return null;
  const chunks=[];
  let size=0;
  try {
    while(true){
      const {done,value}=await reader.read();
      if(done) break;
      size+=value.byteLength;
      if(size>limit){await reader.cancel();return null;}
      chunks.push(value);
    }
    return JSON.parse(await new Blob(chunks).text());
  } catch {return null;}
}
function projectState(state,account) {
  const result={...state};
  if(account.role!=='review') {
    result.guardMotion=Object.fromEntries(onDutyGuards(state).map(([id])=>[id,state.incidents.find(item=>item.assignee===id&&pending(item)&&item.locationSource!=='unavailable')]).filter(([,item])=>item).map(([id,item])=>[id,{room:item.room,type:item.type,status:item.status,timing:item.timing,acceptedAt:item.acceptedAt}]));
  }
  if(account.role!=='review'){delete result.audit;delete result.seals;}
  if(account.role==='doctor') result.incidents=state.incidents.filter(item=>item.source!=='control');
  if(account.role==='guard'){
    delete result.entries;
    delete result.checkin;
    delete result.coverage;
    result.incidents=state.incidents.filter(item=>guardCanSee(item,account.guard));
    result.incidents=result.incidents.map(({timeline,...item})=>item);
  }
  if(account.role==='review'){
    result.sharing=false;
    result.room='duty';
    delete result.entries;
    delete result.checkin;
    delete result.coverage;
    result.incidents=state.incidents.filter(item=>!pending(item));
  }
  return result;
}
function applyCommand(state,command,account,now) {
  const {action,id,value}=command;
  if(action==='set-timing' && ['fast','hospital'].includes(value)) {state.settings=value;return state;}
  if(action==='reset') return {...initial(),roster:state.roster};
  if(['run-respond','run-no-ack','run-late'].includes(action)) {
    if(state.incidents.some(item=>item.type==='sos'&&pending(item))) return null;
    act(state,{role:'doctor',action:'room',value:'duty'},now);
    if(!state.sharing) act(state,{role:'doctor',action:'share'},now);
    createIncident(state,'sos',now,{timing:state.settings});
    if(action==='run-late'&&state.incidents[0].assignee) act(state,{role:'guard',guard:state.incidents[0].assignee,action:'accept',id:state.incidents[0].id},now);
    return state;
  }
  return act(state,{action,id,value,role:account.role,guard:account.guard},now)?state:null;
}
async function updateConsole(db,account,now,command=null) {
  if(command && (!permitted[account.role].has(command.action) ||
    command.action==='resolve' && command.value!==undefined && (typeof command.value!=='string'||command.value.length>240))) return json({error:'Action not allowed.'},403);
  await db.prepare('INSERT OR IGNORE INTO console_state (id,revision,snapshot) VALUES (1,0,?)').bind(JSON.stringify(initial())).run();
  for(let retry=0;retry<5;retry++){
    const row=await db.prepare('SELECT revision,snapshot FROM console_state WHERE id=1').first();
    let state=JSON.parse(row.snapshot);
    if(account.role==='guard'&&guardRecords(state)[account.guard]?.removed) return json({error:'Guard is off duty.'},401);
    const changed=advance(state,now);
    if(command){
      state=applyCommand(state,command,account,now);
      if(!state) return json({error:'This action is no longer available. Refresh and try again.'},409);
      if(['resolve','cancel'].includes(command.action)){
        const chain=await seal(state,digest);
        state.seals=chain.map(({id,hash,previous})=>({id,hash,previous}));
      }
    }
    if(!command&&!changed) return json({account,state:projectState(state,account),revision:row.revision});
    const update=await db.prepare('UPDATE console_state SET revision=revision+1,snapshot=? WHERE id=1 AND revision=?')
      .bind(JSON.stringify(state),row.revision).run();
    if(update.meta.changes) return json({account,state:projectState(state,account),revision:row.revision+1});
  }
  return json({error:'The console is busy. Try again.'},409);
}
async function consoleApi(request,path,db,now) {
  const {method}=request;
  const origin=request.headers.get('Origin');
  if(method==='POST' && (origin && origin!==new URL(request.url).origin || request.headers.get('Sec-Fetch-Site')==='cross-site')) return json({error:'Request origin not allowed.'},403);
  if(path==='/api/login'&&method==='POST') return submitLogin(db,await readBody(request),now,request);
  const account=await sessionAccount(request,db,now);
  if(!account) return json({error:'Sign in to continue.'},401);
  if(path==='/api/session'&&method==='GET') return json({account});
  if(path==='/api/logout'&&method==='POST'){
    await db.prepare('DELETE FROM console_sessions WHERE token_hash=?').bind(await sessionDigest(request,authorizationTokens(request).session)).run();
    return json({signedOut:true});
  }
  if(path==='/api/console'&&method==='GET') return updateConsole(db,account,now);
  if(path==='/api/console'&&method==='POST'){
    const command=await readBody(request);
    if(typeof command?.action!=='string') return json({error:'Invalid action.'},400);
    if(command.workspaceId!==account.id) return json({error:'The signed-in workspace changed.'},409);
    return updateConsole(db,account,now,command);
  }
  return json({error:'Not found.'},404);
}
