const sessionDuration = 30 * 60_000;
const freshness = 120_000;
const findRoute = /^\/api\/location\/([0-9a-f]{32})$/;
const sessionToken = /^[0-9a-f]{64}$/;
const numberIn = (value,min,max)=>typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max;
function json(data,status=200) {
  return Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
}
function random(length) {
  return Array.from(crypto.getRandomValues(new Uint8Array(length)),b=>b.toString(16).padStart(2,'0')).join('');
}
async function digest(secret) {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
async function create(db,now) {
  const id=random(16), doctor=random(32), guard=random(32), control=random(32);
  const [ownerHash,guardHash,controlHash]=await Promise.all([digest(doctor),digest(guard),digest(control)]);
  await db.batch([
    db.prepare('DELETE FROM gps_shares WHERE expires_at <= ?').bind(now),
    db.prepare('UPDATE gps_shares SET lat=NULL,lng=NULL,accuracy=NULL,captured_at=NULL,received_at=NULL WHERE received_at < ?').bind(now-freshness),
    db.prepare('INSERT INTO gps_shares (id,doctor_hash,guard_hash,control_hash,expires_at) VALUES (?,?,?,?,?)').bind(id,ownerHash,guardHash,controlHash,now+sessionDuration),
  ]);
  return json({id,doctor,guard,control,expiresAt:now+sessionDuration},201);
}
async function fromShare(request,db,id,now,account) {
  const token=authorizationTokens(request).share;
  if (!token) return json({error:'Location link required'},401);
  const tokenHash=await digest(token);
  const row=await db.prepare('SELECT * FROM gps_shares WHERE id=? AND (doctor_hash=? OR guard_hash=? OR control_hash=?)').bind(id,tokenHash,tokenHash,tokenHash).first();
  if (!row) return json({error:'Sharing has ended or this link is invalid'},404);
  const audience = row.guard_hash===tokenHash?'guard':row.control_hash===tokenHash?'control':'doctor';
  if (audience !== account.role) return json({error:'This location link is for a different workspace.'},403);
  if (row.expires_at<=now) {
    await db.prepare('DELETE FROM gps_shares WHERE id=? AND expires_at<=?').bind(id,now).run();
    return json({error:'This share has expired'},410);
  }
  if (request.method==='GET') {
    const role=audience;
    const fresh=row.received_at!==null&&now-row.received_at<=freshness;
    const fix=fresh?{lat:row.lat,lng:row.lng,accuracy:row.accuracy,capturedAt:row.captured_at}:null;
    if (!fresh&&row.received_at!==null) {
      await db.prepare('UPDATE gps_shares SET lat=NULL,lng=NULL,accuracy=NULL,captured_at=NULL,received_at=NULL WHERE id=? AND received_at=?').bind(id,row.received_at).run();
    }
    return json({role,expiresAt:row.expires_at,fix});
  }
  if (row.doctor_hash!==tokenHash) return json({error:'Only the sharing device may update location'},403);
  if (request.method==='DELETE') {
    await db.prepare('DELETE FROM gps_shares WHERE id=? AND doctor_hash=?').bind(id,tokenHash).run();
    return json({stopped:true});
  }
  if (request.method!=='PUT') return json({error:'Method not allowed'},405);
  const reader=request.body?.getReader();
  if (!reader) return json({error:'GPS coordinates required'},400);
  const pieces=[];
  let size=0;
  try {
    while (true) {
      const {value,done}=await reader.read();
      if (done) break;
      size+=value.byteLength;
      if (size>1024) {await reader.cancel();return json({error:'GPS update too large'},413);}
      pieces.push(value);
    }
  } catch {return json({error:'GPS update unreadable'},400);}
  let fix;
  try {fix=JSON.parse(await new Blob(pieces).text());} catch {return json({error:'Invalid GPS update'},400);}
  if (!fix || !numberIn(fix.lat,-90,90)||!numberIn(fix.lng,-180,180)||!numberIn(fix.accuracy,0,10_000_000)||!numberIn(fix.capturedAt,now-freshness,now+30_000)) return json({error:'Invalid or stale GPS fix'},400);
  const result=await db.prepare('UPDATE gps_shares SET lat=?,lng=?,accuracy=?,captured_at=?,received_at=? WHERE id=? AND doctor_hash=? AND expires_at>? AND (captured_at IS NULL OR captured_at<=?)')
    .bind(fix.lat,fix.lng,fix.accuracy,fix.capturedAt,now,id,tokenHash,now,fix.capturedAt).run();
  if (!result.meta.changes) return json({error:'Share ended or a newer fix has already arrived'},409);
  return json({receivedAt:now});
}
export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      if (!env.GPS_DB) return json({error:'GPS service unavailable'},503);
      const now=Date.now();
      if (!url.pathname.startsWith('/api/location')) return consoleApi(request,url.pathname,env.GPS_DB,now);
      const account=await sessionAccount(request,env.GPS_DB,now);
      if (!account) return json({error:'Sign in to continue.'},401);
      if (url.pathname==='/api/location') {
        if (account.role!=='doctor') return json({error:'Only Doctor can start location sharing.'},403);
        if (request.method!=='POST') return json({error:'Method not allowed'},405);
        if (request.headers.get('Content-Type')!=='application/json') return json({error:'Invalid request format'},415);
        return create(env.GPS_DB,now);
      }
      const match=findRoute.exec(url.pathname);
      return match?fromShare(request,env.GPS_DB,match[1],now,account):json({error:'Not found'},404);
    }
    if (!(url.pathname in assets) || !Object.hasOwn(assets,url.pathname)) return new Response('Not found',{status:404});
    const mime=url.pathname==='/'?'text/html':url.pathname.endsWith('.css')?'text/css':'text/javascript';
    return new Response(assets[url.pathname],{headers:{'Content-Type':mime+'; charset=utf-8','Cache-Control':'no-cache','Referrer-Policy':'no-referrer','Permissions-Policy':'geolocation=(self)','X-Content-Type-Options':'nosniff'}});
  },
};
