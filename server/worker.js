const collections = ['talents', 'stories', 'notices'];
const allowed = {
  talents: { name: 90, kind: 80, city: 90 },
  stories: { title: 160, desc: 1200 },
  notices: { title: 160, type: ['Casting call','Workshop'], detail: 300, body: 3000, deadline: 10, status: ['Open','Closed'] }
};
const months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
function json(value,status=200,extraHeaders={}) {
  return Response.json(value,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',...extraHeaders}});
}
function owner(request, env) {
  const email = request.headers.get('oai-authenticated-user-email');
  return Boolean(request.headers.get('oai-authenticated-user-id') && email && env.CASTING_ADMIN_EMAIL &&
    email.toLowerCase() === env.CASTING_ADMIN_EMAIL.toLowerCase());
}
const passwordIterations=310000;
const passwordSessionSeconds=8*60*60;
const passwordCookie='casting_admin_session';
const encoder=new TextEncoder();
function encode64url(bytes) {
  let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function decode64url(value) {
  if(typeof value!=='string'||!/^[-_A-Za-z0-9]+$/.test(value))return null;
  try {const binary=atob(value.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-value.length%4)%4));return Uint8Array.from(binary,c=>c.charCodeAt(0));}
  catch{return null;}
}
function equalBytes(a,b) {
  if(!(a instanceof Uint8Array)||!(b instanceof Uint8Array)||a.length!==b.length)return false;
  let difference=0;for(let i=0;i<a.length;i++)difference|=a[i]^b[i];
  return difference===0;
}
async function passwordHash(password,salt) {
  const material=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:passwordIterations,hash:'SHA-256'},material,256));
}
async function adminPasswordRecord(db) {
  return db.prepare('SELECT salt,password_hash,failed_attempts,locked_until FROM admin_password WHERE id=1').first();
}
async function signPasswordSession(hash,expiration) {
  const key=await crypto.subtle.importKey('raw',hash,{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return encode64url(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode('casting-admin-session:v1:'+expiration))));
}
async function hasPasswordSession(request,record) {
  if(!record)return false;
  const cookie=request.headers.get('Cookie')?.split(';').map(part=>part.trim()).find(part=>part.startsWith(passwordCookie+'='));
  const token=cookie?.slice(passwordCookie.length+1)||'';
  const [expirationText,signature,...extra]=token.split('.');
  const expiration=Number(expirationText),now=Math.floor(Date.now()/1000),hash=decode64url(record.password_hash),sig=decode64url(signature);
  if(extra.length||!Number.isSafeInteger(expiration)||expiration<=now||expiration>now+passwordSessionSeconds||!hash||!sig)return false;
  const key=await crypto.subtle.importKey('raw',hash,{name:'HMAC',hash:'SHA-256'},false,['verify']);
  return crypto.subtle.verify('HMAC',key,sig,encoder.encode('casting-admin-session:v1:'+expiration));
}
async function establishPasswordSession(record) {
  const expiration=Math.floor(Date.now()/1000)+passwordSessionSeconds;
  const signature=await signPasswordSession(decode64url(record.password_hash),expiration);
  return `${passwordCookie}=${expiration}.${signature}; Path=/; Max-Age=${passwordSessionSeconds}; Secure; HttpOnly; SameSite=Strict`;
}
function clearPasswordSession() {
  return `${passwordCookie}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Strict`;
}
async function setOrVerifyPassword(request,env) {
  if(request.headers.get('Origin')!==new URL(request.url).origin)return json({error:'Invalid origin.'},403);
  if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'Expected JSON.'},415);
  if(Number(request.headers.get('Content-Length'))>2048)return json({error:'Password request too large.'},413);
  let input,text;
  try{text=await request.text();if(text.length>2048)return json({error:'Password request too large.'},413);input=JSON.parse(text);}catch{return json({error:'Invalid request.'},400);}
  const password=input?.password;
  if(typeof password!=='string'||password.length>128)return json({error:'Enter a valid password.'},400);
  let record=await adminPasswordRecord(env.DB);
  if(!record) {
    if(password.length<6||password.trim().length<6)return json({error:'Choose a password with at least 6 characters.'},400);
    if(input.confirmation!==password)return json({error:'The passwords do not match.'},400);
    const salt=crypto.getRandomValues(new Uint8Array(16));
    const hash=await passwordHash(password,salt);
    const result=await env.DB.prepare('INSERT INTO admin_password(id,salt,password_hash,failed_attempts,locked_until) VALUES(1,?,?,0,0) ON CONFLICT(id) DO NOTHING').bind(encode64url(salt),encode64url(hash)).run();
    if(!result.meta.changes)return json({error:'The admin password was just set. Reload the page to sign in.'},409);
    record={password_hash:encode64url(hash)};
    return json({ok:true,configured:true},200,{'Set-Cookie':await establishPasswordSession(record)});
  }
  const now=Math.floor(Date.now()/1000);
  if(Number(record.locked_until)>now)return json({error:'Too many attempts. Try again in 15 minutes.'},429);
  if(Number(record.locked_until)>0||Number(record.failed_attempts)>=5) {
    await env.DB.prepare('UPDATE admin_password SET failed_attempts=0,locked_until=0 WHERE id=1').run();
    record={...record,failed_attempts:0,locked_until:0};
  }
  const salt=decode64url(record.salt),expected=decode64url(record.password_hash);
  const actual=salt&&expected?await passwordHash(password,salt):null;
  const valid=equalBytes(actual,expected);
  if(!valid) {
    const lockUntil=Number(record.failed_attempts)>=4?now+900:0;
    await env.DB.prepare('UPDATE admin_password SET failed_attempts=failed_attempts+1,locked_until=CASE WHEN failed_attempts+1>=5 THEN ? ELSE locked_until END WHERE id=1').bind(lockUntil).run();
    return json({error:lockUntil?'Too many attempts. Try again in 15 minutes.':'Incorrect password.'},401);
  }
  await env.DB.prepare('UPDATE admin_password SET failed_attempts=0,locked_until=0 WHERE id=1').run();
  return json({ok:true,configured:true},200,{'Set-Cookie':await establishPasswordSession(record)});
}
async function catalog(db) {
  const data = structuredClone(base);
  const {results} = await db.prepare('SELECT collection,item_id,fields,revision FROM content_edits ORDER BY rowid').all();
  for (const row of results) {
    const list = data[row.collection];
    let item = list.find(item => item.id === row.item_id);
    if (!item) { item={id:row.item_id}; list.unshift(item); }
    const fields=JSON.parse(row.fields);
    delete fields.writeToken;
    Object.assign(item,fields,{revision:row.revision});
  }
  return data;
}
async function save(request, env, collection, id) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return json({error:'Invalid origin.'},403);
  const multipart=collection==='talents' && request.headers.get('Content-Type')?.startsWith('multipart/form-data');
  if (!multipart && !request.headers.get('Content-Type')?.startsWith('application/json')) return json({error:'Expected form data or JSON.'},415);
  if(Number(request.headers.get('Content-Length'))>8000000)return json({error:'Upload too large.'},413);
  const uploads=[];
  let text;
  if(multipart) {
    const data=await request.formData();
    text=data.get('record');
    for(const [key,file] of data) if(key!=='record')uploads.push([key,file]);
  } else text=await request.text();
  if (typeof text!=='string' || text.length > 160000) return json({error:'Entry too long.'},413);
  let input;
  try { input=JSON.parse(text); } catch { return json({error:'Invalid entry.'},400); }
  if (!input || !Number.isSafeInteger(input.revision) || input.revision < 0 || !input.fields) return json({error:'Invalid revision or fields.'},400);
  const manualTalent=collection==='talents' && /^talent-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
  if (!manualTalent && !base[collection].some(item=>item.id===id) && !(collection==='notices' && /^notice-[a-f0-9-]{36}$/.test(id))) return json({error:'Unknown record.'},404);
  const fields={};
  for (const [key,rule] of Object.entries(allowed[collection])) {
    const value=input.fields[key];
    if (typeof value!=='string' || !value.trim() || (Array.isArray(rule) ? !rule.includes(value) : value.trim().length>rule))
      return json({error:'Check the '+key+' field.'},400);
    fields[key]=value.trim();
  }
  if (manualTalent) {
    const {about='',portraitUrl=''}=input.fields;
    if(typeof about!=='string' || about.length>2000 || typeof portraitUrl!=='string' || portraitUrl.length>2048)
      return json({error:'Check the portrait URL and biography length.'},400);
    fields.about=about.trim();
    fields.portraitUrl=portraitUrl.trim();
    if(fields.portraitUrl) {
      let url;
      try { url=new URL(fields.portraitUrl); } catch {}
      if(url?.protocol!=='https:' || url.username || url.password) return json({error:'Enter an HTTPS image URL.'},400);
      fields.portraitUrl=url.href;
    }
  }
  if (collection==='notices') {
    const date=new Date(fields.deadline+'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fields.deadline) || !Number.isFinite(+date) || date.toISOString().slice(0,10)!==fields.deadline)
      return json({error:'Choose a valid deadline.'},400);
    fields.date=fields.deadline.slice(-2);
    fields.month=months[date.getUTCMonth()]+' '+date.getUTCFullYear();
    fields.open=fields.status==='Open';
  }
  const newTalent=manualTalent && input.revision===0;
  if(newTalent && !input.registration)return json({error:'Complete the registration form.'},400);
  if(collection==='talents' && input.registration)fields.writeToken=crypto.randomUUID();
  const payload=JSON.stringify(fields);
  const edit = input.revision === 0
    ? env.DB.prepare('INSERT INTO content_edits(collection,item_id,fields,revision) VALUES(?,?,?,1) ON CONFLICT DO NOTHING').bind(collection,id,payload)
    : env.DB.prepare('UPDATE content_edits SET fields=?,revision=revision+1 WHERE collection=? AND item_id=? AND revision=?').bind(payload,collection,id,input.revision);
  if(fields.writeToken)return saveTalentRegistration(env.DB,id,input,fields,edit,uploads,newTalent);
  const result=await edit.run();
  if (!result.meta.changes) return json({error:'This record changed in another session. Reload the panel before saving.'},409);
  return json({revision:input.revision+1});
}
export default {
  async fetch(request,env) {
    const path=new URL(request.url).pathname;
    const siteOwner=owner(request,env);
    try {
      const needsAdminState=path==='/admin' || path==='/admin/' || path==='/catalog.js' || path.startsWith('/api/admin');
      const passwordRecord=siteOwner&&needsAdminState?await adminPasswordRecord(env.DB):null;
      const admin=Boolean(siteOwner&&passwordRecord&&await hasPasswordSession(request,passwordRecord));
      if(path.startsWith('/api/admin')&&!siteOwner)return json({error:'Sign in as the site owner.'},403);
      if(path.startsWith('/api/admin')&&path!=='/api/admin/session'&&path!=='/api/admin/logout'&&!admin)
        return json({error:'Enter the admin password to continue.'},401);
      if(path==='/api/admin/session') {
        if(request.method==='GET')return json({configured:Boolean(passwordRecord),authenticated:admin});
        if(request.method==='POST') {
          try{return await setOrVerifyPassword(request,env);}
          catch(error){console.error('Admin password setup failed',error?.name||'Error',error?.message||'Unknown error');throw error;}
        }
        return json({error:'Method not allowed.'},405);
      }
      if(path==='/api/admin/logout') {
        if(request.method!=='POST')return json({error:'Method not allowed.'},405);
        if(request.headers.get('Origin')!==new URL(request.url).origin)return json({error:'Invalid origin.'},403);
        return json({ok:true},200,{'Set-Cookie':clearPasswordSession()});
      }
      if (path==='/api/admin' && request.method==='GET') {
        const data=await catalog(env.DB);
        await attachPrivateDetails(env.DB,data);
        return json({...data,registrationSections});
      }
      const photoRoute=path.match(/^\/api\/admin\/photos\/([a-z0-9-]+)\/([A-Za-z0-9]+)$/);
      if(photoRoute && photoSlots.has(photoRoute[2]) && request.method==='GET') {
        const row=await env.DB.prepare('SELECT mime,image FROM talent_photos WHERE talent_id=? AND slot=?').bind(photoRoute[1],photoRoute[2]).first();
        if(!row)return json({error:'Photo not found.'},404);
        return new Response(new Uint8Array(row.image),{headers:{'Content-Type':row.mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
      }
      if (path.startsWith('/api/admin/')) {
        const [, , , collection, id, ...extra]=path.split('/');
        if (request.method!=='PUT' || !collections.includes(collection) || !id || extra.length) return json({error:'Unknown operation.'},404);
        return await save(request,env,collection,id);
      }
      if (!['GET','HEAD'].includes(request.method)) return json({error:'Method not allowed.'},405);
      if (path==='/catalog.js') {
        const content={...await catalog(env.DB),registrationSections,canManage:admin};
        return new Response('window.castingCatalog = '+JSON.stringify(content)+';',{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
      }
      if (path==='/admin.html') return new Response(null,{status:404});
      const adminPath=path==='/admin'||path==='/admin/';
      const key=path==='/'?'/index.html':adminPath?(!siteOwner?'/admin-login.html':admin?'/admin.html':'/admin-password.html'):path;
      if (!Object.hasOwn(assets,key)) return new Response('Not found',{status:404});
      const [type,encoded]=assets[key];
      const bytes=request.method==='HEAD'?null:Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
      return new Response(bytes,{headers:{'Content-Type':type,'X-Content-Type-Options':'nosniff','Cache-Control':type==='image/webp'?'private, max-age=86400':'private, no-store'}});
    } catch {return json({error:'Could not access site content. Try again shortly.'},503);}
  }
};
