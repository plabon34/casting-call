import { createClient } from 'npm:@supabase/supabase-js@2';
import base from './catalog.json' with { type: 'json' };
import registrationSections from './registration.json' with { type: 'json' };

const url = Deno.env.get('SUPABASE_URL')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const allowedOrigins = new Set([
  'https://plabon34.github.io',
  'https://casting-call-dhaka-studio.mashrur-ahme-7404.chatgpt.site',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
]);
const rules: Record<string, Record<string, number | string[]>> = {
  talents: { name: 90, kind: 80, city: 90 },
  stories: { title: 160, desc: 1200 },
  notices: { title: 160, type: ['Casting call', 'Workshop'], detail: 300, body: 3000, deadline: 10, status: ['Open', 'Closed'] },
};
const photoSlots = new Set(registrationSections.flatMap((s: any) => s.fields).filter((f: any) => f.type === 'file').map((f: any) => f.key));
const headersFor = (origin: string | null) => ({
  'Access-Control-Allow-Origin': origin && allowedOrigins.has(origin) ? origin : 'https://plabon34.github.io',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin',
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
});
function reply(body: unknown, status = 200, origin: string | null = null, extra: Record<string,string> = {}) {
  return Response.json(body, { status, headers: { ...headersFor(origin), ...extra } });
}
function mergeCatalog(rows: any[]) {
  const data = structuredClone(base) as any;
  for (const row of rows) {
    const list = data[row.collection];
    if (!list) continue;
    let item = list.find((entry: any) => entry.id === row.item_id);
    if (!item) { item = { id: row.item_id }; list.unshift(item); }
    const fields = { ...row.fields };
    delete fields.writeToken;
    Object.assign(item, fields, { revision: row.revision });
  }
  return data;
}
async function getCatalog() {
  const { data, error } = await db.from('content_edits').select('collection,item_id,fields,revision').order('updated_at');
  if (error) throw error;
  return mergeCatalog(data || []);
}
async function adminUser(request: Request) {
  const token = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user || !data.user.email_confirmed_at) return null;
  const { data: admin } = await db.from('admin_allowlist').select('email').eq('email', data.user.email?.toLowerCase() || '').maybeSingle();
  if (!admin) return null;
  return data.user;
}
function validateRegistration(raw: any, required: boolean) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Check the registration details.');
  const result: Record<string, unknown> = {};
  for (const field of registrationSections.flatMap((s: any) => s.fields) as any[]) {
    if (field.type === 'file' || field.key === 'stageName' || field.key === 'city') continue;
    const value = raw[field.key];
    if (field.type === 'checkbox') {
      if (required && field.required && value !== true) throw new Error('Confirm both permissions in Review.');
      result[field.key] = value === true;
      continue;
    }
    if (value == null || value === '') {
      if (required && field.required) throw new Error(`Complete ${field.label}.`);
      continue;
    }
    if (typeof value !== 'string' || value.length > (field.type === 'textarea' ? 6000 : 1500)) throw new Error(`Check ${field.label}.`);
    const text = value.trim();
    if (required && field.required && !text) throw new Error(`Complete ${field.label}.`);
    if (field.type === 'select' && !field.options.includes(text)) throw new Error(`Check ${field.label}.`);
    if (field.type === 'email' && !/^[^\s@]+@[^\s@]+$/.test(text)) throw new Error(`Check ${field.label}.`);
    if (field.type === 'number' && (!Number.isFinite(Number(text)) || Number(text) < 0)) throw new Error(`Check ${field.label}.`);
    if (field.type === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !Number.isFinite(Date.parse(text)))) throw new Error(`Check ${field.label}.`);
    if (field.type === 'url') { let parsed: URL | null = null; try { parsed = new URL(text); } catch {} if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) throw new Error(`Check ${field.label}.`); }
    result[field.key] = text;
  }
  return result;
}
function validImage(bytes: Uint8Array) {
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if ([137,80,78,71,13,10,26,10].every((v, i) => bytes[i] === v)) return 'image/png';
  if (String.fromCharCode(...bytes.slice(0,4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8,12)) === 'WEBP') return 'image/webp';
  return null;
}
async function save(request: Request, origin: string | null, collection: string, id: string) {
  if (origin !== new URL(request.url).origin && !allowedOrigins.has(origin || '')) return reply({ error: 'Invalid origin.' }, 403, origin);
  const multipart = collection === 'talents' && request.headers.get('Content-Type')?.startsWith('multipart/form-data');
  if (!multipart && !request.headers.get('Content-Type')?.startsWith('application/json')) return reply({ error: 'Expected form data or JSON.' }, 415, origin);
  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > 8_000_000) return reply({ error: 'Upload too large.' }, 413, origin);
  const uploads: Array<[string,File]> = [];
  let raw: string | null;
  if (multipart) {
    const form = await request.formData(); raw = form.get('record') as string | null;
    for (const [key, value] of form) if (key !== 'record' && value instanceof File) uploads.push([key, value]);
  } else raw = await request.text();
  if (!raw || raw.length > 160_000) return reply({ error: 'Entry too long.' }, 413, origin);
  let input: any; try { input = JSON.parse(raw); } catch { return reply({ error: 'Invalid entry.' }, 400, origin); }
  if (!input || !Number.isSafeInteger(input.revision) || input.revision < 0 || !input.fields || typeof input.fields !== 'object') return reply({ error: 'Invalid revision or fields.' }, 400, origin);
  const data = await getCatalog();
  const manualTalent = collection === 'talents' && /^talent-[a-f0-9-]{36}$/.test(id);
  if (!manualTalent && !data[collection]?.some((item: any) => item.id === id) && !(collection === 'notices' && /^notice-[a-f0-9-]{36}$/.test(id))) return reply({ error: 'Unknown record.' }, 404, origin);
  const fields: Record<string, any> = {};
  for (const [key, rule] of Object.entries(rules[collection])) {
    const value = input.fields[key];
    if (typeof value !== 'string' || !value.trim() || (Array.isArray(rule) ? !rule.includes(value) : value.trim().length > (rule as number))) return reply({ error: `Check the ${key} field.` }, 400, origin);
    fields[key] = value.trim();
  }
  if (manualTalent) {
    const { about = '', portraitUrl = '' } = input.fields;
    if (typeof about !== 'string' || about.length > 2000 || typeof portraitUrl !== 'string' || portraitUrl.length > 2048) return reply({ error: 'Check the portrait URL and biography length.' }, 400, origin);
    fields.about = about.trim(); fields.portraitUrl = portraitUrl.trim();
    if (fields.portraitUrl) { let parsed: URL | null = null; try { parsed = new URL(fields.portraitUrl); } catch {} if (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password) return reply({ error: 'Enter an HTTPS image URL.' }, 400, origin); fields.portraitUrl = parsed.href; }
  }
  if (collection === 'notices') {
    const date = new Date(fields.deadline + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fields.deadline) || !Number.isFinite(+date) || date.toISOString().slice(0,10) !== fields.deadline) return reply({ error: 'Choose a valid deadline.' }, 400, origin);
    fields.date = fields.deadline.slice(-2); fields.month = `${['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'][date.getUTCMonth()]} ${date.getUTCFullYear()}`; fields.open = fields.status === 'Open';
  }
  const newTalent = manualTalent && input.revision === 0;
  if (newTalent && !input.registration) return reply({ error: 'Complete the registration form.' }, 400, origin);
  const previous = newTalent ? null : await db.from('talent_registration').select('details').eq('talent_id', id).maybeSingle();
  if (previous?.error) throw previous.error;
  let details: Record<string, unknown> | null = null;
  if (collection === 'talents' && input.registration) {
    try { details = validateRegistration(input.registration, newTalent || (previous?.data?.details?.accuracy === true && previous?.data?.details?.visibility === true)); }
    catch (error) { return reply({ error: (error as Error).message }, 400, origin); }
  }
  if (collection === 'talents' && input.registration) {
    for (const [slot, file] of uploads) {
      if (!photoSlots.has(slot) || file.size <= 0 || file.size > 1_500_000) return reply({ error: 'Each photograph must be JPEG, PNG or WebP under 1.5 MB.' }, 400, origin);
      const bytes = new Uint8Array(await file.arrayBuffer()), mime = validImage(bytes);
      if (!mime) return reply({ error: 'Choose a JPEG, PNG or WebP photograph.' }, 400, origin);
      const path = `${id}/${slot}`;
      const uploaded = await db.storage.from('talent-photos').upload(path, bytes, { contentType: mime, upsert: true });
      if (uploaded.error) throw uploaded.error;
      const savedPhoto = await db.from('talent_photos').upsert({ talent_id: id, slot, filename: file.name.slice(0,200), mime, object_path: path }, { onConflict: 'talent_id,slot' });
      if (savedPhoto.error) throw savedPhoto.error;
    }
  }
  if (fields.writeToken) delete fields.writeToken;
  const { data: changed, error } = await db.rpc('save_content_edit', { p_collection: collection, p_item_id: id, p_fields: fields, p_expected_revision: input.revision });
  if (error) throw error;
  if (!changed) return reply({ error: 'This record changed in another session. Reload the panel before saving.' }, 409, origin);
  if (details) { const saved = await db.from('talent_registration').upsert({ talent_id: id, details }, { onConflict: 'talent_id' }); if (saved.error) throw saved.error; }
  const photoNames: Record<string,string> = {};
  if (uploads.length) { const photos = await db.from('talent_photos').select('slot,filename').eq('talent_id', id); if (photos.error) throw photos.error; for (const photo of photos.data || []) photoNames[photo.slot] = photo.filename; }
  return reply({ revision: input.revision + 1, ...(details ? { registration: details } : {}), ...(uploads.length ? { photos: photoNames } : {}) }, 200, origin);
}

Deno.serve(async (request) => {
  const origin = request.headers.get('Origin');
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headersFor(origin) });
  if (origin && !allowedOrigins.has(origin)) return reply({ error: 'Origin not allowed.' }, 403, origin);
  const path = new URL(request.url).pathname.replace(/^\/functions\/v1\/casting-api/, '') || '/';
  try {
    if (request.method === 'GET' && path === '/catalog.js') {
      const catalog = await getCatalog();
      return new Response(`window.castingCatalog = ${JSON.stringify({ ...catalog, registrationSections, canManage: false })};`, { headers: { ...headersFor(origin), 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=60' } });
    }
    if (request.method === 'GET' && path === '/catalog') {
      const catalog = await getCatalog();
      return reply({ ...catalog, registrationSections, canManage: false }, 200, origin, { 'Cache-Control': 'public, max-age=60' });
    }
    const secured = path === '/api/admin' || path.startsWith('/api/admin/');
    const user = secured ? await adminUser(request) : null;
    if (secured && !user) return reply({ error: 'Sign in with an authorized casting admin account.' }, 401, origin);
    if (path === '/api/admin' && request.method === 'GET') {
      const [catalog, registrations, photos] = await Promise.all([
        getCatalog(), db.from('talent_registration').select('talent_id,details'), db.from('talent_photos').select('talent_id,slot,filename,object_path'),
      ]);
      if (registrations.error) throw registrations.error; if (photos.error) throw photos.error;
      for (const row of registrations.data || []) { const item = catalog.talents.find((t: any) => t.id === row.talent_id); if (item) item.registration = row.details; }
      for (const row of photos.data || []) {
        const item = catalog.talents.find((t: any) => t.id === row.talent_id);
        if (item) {
          (item.photos ||= {})[row.slot] = row.filename;
          const signed = await db.storage.from('talent-photos').createSignedUrl(row.object_path, 60);
          if (!signed.error) (item.photoUrls ||= {})[row.slot] = signed.data.signedUrl;
        }
      }
      return reply({ ...catalog, registrationSections }, 200, origin);
    }
    let match = path.match(/^\/api\/admin\/([a-z]+)\/([a-z0-9-]+)$/);
    if (match && request.method === 'PUT' && match[1] in rules) return await save(request, origin, match[1], match[2]);
    if (request.method === 'GET' && (match = path.match(/^\/api\/admin\/photos\/([a-z0-9-]+)\/([A-Za-z0-9]+)$/))) {
      if (!photoSlots.has(match[2])) return reply({ error: 'Photo not found.' }, 404, origin);
      const { data, error } = await db.from('talent_photos').select('object_path').eq('talent_id', match[1]).eq('slot', match[2]).maybeSingle();
      if (error) throw error; if (!data) return reply({ error: 'Photo not found.' }, 404, origin);
      const signed = await db.storage.from('talent-photos').createSignedUrl(data.object_path, 60);
      if (signed.error) throw signed.error;
      return Response.redirect(signed.data.signedUrl, 302);
    }
    if (path.startsWith('/api/admin/')) return reply({ error: 'Unknown operation.' }, 404, origin);
    return reply({ error: 'Not found.' }, 404, origin);
  } catch (error) {
    console.error('Casting API error:', (error as Error)?.message || 'unknown');
    return reply({ error: 'Could not access site content. Try again shortly.' }, 503, origin);
  }
});
