const registrationFields=registrationSections.flatMap(section=>section.fields);
const photoSlots=new Set(registrationFields.filter(f=>f.type==='file').map(f=>f.key));
const maxImageBytes=1500000;

function validatedRegistration(raw,required) {
  if(!raw || typeof raw!=='object' || Array.isArray(raw)) throw Error('Check the registration details.');
  const details={};
  for(const field of registrationFields) {
    if(['file'].includes(field.type) || field.key==='stageName' || field.key==='city') continue;
    const value=raw[field.key];
    if(field.type==='checkbox') {
      if(required && field.required && value!==true) throw Error('Confirm both permissions in Review.');
      details[field.key]=value===true;
      continue;
    }
    if(value==null || value==='') {
      if(required && field.required) throw Error('Complete '+field.label+'.');
      continue;
    }
    if(typeof value!=='string' || value.length>(field.type==='textarea'?6000:1500)) throw Error('Check '+field.label+'.');
    const text=value.trim();
    if(required && field.required && !text) throw Error('Complete '+field.label+'.');
    if(field.type==='select' && !field.options.includes(text)) throw Error('Check '+field.label+'.');
    if(field.type==='email' && !/^[^\s@]+@[^\s@]+$/.test(text)) throw Error('Check '+field.label+'.');
    if(field.type==='number' && (!Number.isFinite(Number(text)) || Number(text)<0)) throw Error('Check '+field.label+'.');
    if(field.type==='date' && (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !Number.isFinite(Date.parse(text)))) throw Error('Check '+field.label+'.');
    if(field.type==='url') { let url; try {url=new URL(text);} catch {} if(!['http:','https:'].includes(url?.protocol))throw Error('Check '+field.label+'.'); }
    details[field.key]=text;
  }
  return details;
}

async function readPhoto(file) {
  if(!file || typeof file.arrayBuffer!=='function' || !file.size || file.size>maxImageBytes) throw Error('Each photograph must be a JPEG, PNG or WebP under 1.5 MB.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  const signature=Array.from(bytes.slice(0,8)).join(',');
  let mime;
  if(bytes[0]===255 && bytes[1]===216 && bytes[2]===255) mime='image/jpeg';
  if(signature==='137,80,78,71,13,10,26,10') mime='image/png';
  if(String.fromCharCode(...bytes.slice(0,4))==='RIFF' && String.fromCharCode(...bytes.slice(8,12))==='WEBP') mime='image/webp';
  if(!mime) throw Error('Choose a JPEG, PNG or WebP photograph.');
  return {bytes, mime, filename:file.name.slice(0,200)};
}

async function attachPrivateDetails(db,data) {
  const [details,photos]=await db.batch([
    db.prepare('SELECT talent_id,details FROM talent_registration'),
    db.prepare('SELECT talent_id,slot,filename FROM talent_photos')
  ]);
  const records=new Map(data.talents.map(t=>[t.id,t]));
  for(const row of details.results) if(records.has(row.talent_id)) records.get(row.talent_id).registration=JSON.parse(row.details);
  for(const row of photos.results) if(records.has(row.talent_id)) (records.get(row.talent_id).photos??={})[row.slot]=row.filename;
}

async function saveTalentRegistration(db,id,input,fields,edit,uploads,isNew) {
  const previous=await db.prepare('SELECT details FROM talent_registration WHERE talent_id=?').bind(id).first();
  const wasComplete=previous && JSON.parse(previous.details).accuracy===true && JSON.parse(previous.details).visibility===true;
  let details;
  const images=[];
  try {
    details=validatedRegistration(input.registration,isNew || wasComplete);
    for(const [slot,file] of uploads) {
      if(!photoSlots.has(slot) || images.some(x=>x.slot===slot)) throw Error('Unknown photo slot.');
      images.push({slot,...await readPhoto(file)});
    }
  }catch(error){return json({error:error.message},400);}
  // The token ties related rows to this successful revision, including simultaneous saves.
  const token=fields.writeToken;
  const guard="EXISTS(SELECT 1 FROM content_edits WHERE collection='talents' AND item_id=? AND json_extract(fields,'$.writeToken')=?)";
  const statements=[edit,db.prepare('INSERT INTO talent_registration(talent_id,details) SELECT ?,? WHERE '+guard+' ON CONFLICT(talent_id) DO UPDATE SET details=excluded.details').bind(id,JSON.stringify(details),id,token)];
  for(const image of images) {
    statements.push(db.prepare('INSERT INTO talent_photos(talent_id,slot,filename,mime,image) SELECT ?,?,?,?,? WHERE '+guard+' ON CONFLICT(talent_id,slot) DO UPDATE SET filename=excluded.filename,mime=excluded.mime,image=excluded.image').bind(id,image.slot,image.filename,image.mime,image.bytes.buffer,id,token));
  }
  const [result]=await db.batch(statements);
  if(!result.meta.changes)return json({error:'This record changed. Reload before saving.'},409);
  return json({revision:input.revision+1,registration:details,photos:Object.fromEntries(images.map(i=>[i.slot,i.filename]))});
}
