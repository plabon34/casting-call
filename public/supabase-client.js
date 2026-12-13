(function () {
  const client = window.supabase.createClient(window.CASTING_SUPABASE_URL, window.CASTING_SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  window.castingSupabase = client;

  function result(body, status = 200) {
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  }
  function adminEmail(user) { return user?.email?.trim().toLowerCase() || ''; }
  async function currentAdmin() {
    const { data: { user } } = await client.auth.getUser();
    if (!user?.email_confirmed_at) return null;
    const { data, error } = await client.from('admin_allowlist').select('email').eq('email', adminEmail(user)).maybeSingle();
    return !error && data ? user : null;
  }
  async function readCatalog(admin) {
    const base = structuredClone(window.castingCatalog);
    const { data: edits, error: editError } = await client.from('content_edits').select('collection,item_id,fields,revision').order('updated_at');
    if (editError) throw editError;
    for (const row of edits || []) {
      const list = base[row.collection];
      if (!list) continue;
      let item = list.find(entry => entry.id === row.item_id);
      if (!item) { item = { id: row.item_id }; list.unshift(item); }
      Object.assign(item, row.fields, { revision: row.revision });
    }
    if (admin) {
      const [registrations, photos] = await Promise.all([
        client.from('talent_registration').select('talent_id,details'),
        client.from('talent_photos').select('talent_id,slot,filename,object_path')
      ]);
      if (registrations.error) throw registrations.error;
      if (photos.error) throw photos.error;
      const people = new Map(base.talents.map(person => [person.id, person]));
      for (const row of registrations.data || []) if (people.has(row.talent_id)) people.get(row.talent_id).registration = row.details;
      for (const row of photos.data || []) {
        const person = people.get(row.talent_id);
        if (!person) continue;
        (person.photos ||= {})[row.slot] = row.filename;
        const { data } = await client.storage.from('talent-photos').createSignedUrl(row.object_path, 60);
        if (data?.signedUrl) (person.photoUrls ||= {})[row.slot] = data.signedUrl;
      }
    }
    return { ...base, registrationSections: window.castingCatalog.registrationSections, canManage: Boolean(admin) };
  }
  const registrationFields = () => (window.castingCatalog.registrationSections || []).flatMap(section => section.fields);
  function validateRegistration(raw, required) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Check the registration details.');
    const details = {};
    for (const field of registrationFields()) {
      if (field.type === 'file' || ['stageName', 'city'].includes(field.key)) continue;
      const value = raw[field.key];
      if (field.type === 'checkbox') {
        if (required && field.required && value !== true) throw Error('Confirm both permissions in Review.');
        details[field.key] = value === true; continue;
      }
      if (value == null || value === '') {
        if (required && field.required) throw Error('Complete ' + field.label + '.');
        continue;
      }
      if (typeof value !== 'string' || value.length > (field.type === 'textarea' ? 6000 : 1500)) throw Error('Check ' + field.label + '.');
      const text = value.trim();
      if (required && field.required && !text) throw Error('Complete ' + field.label + '.');
      if (field.type === 'select' && !field.options.includes(text)) throw Error('Check ' + field.label + '.');
      if (field.type === 'email' && !/^[^\s@]+@[^\s@]+$/.test(text)) throw Error('Check ' + field.label + '.');
      if (field.type === 'number' && (!Number.isFinite(Number(text)) || Number(text) < 0)) throw Error('Check ' + field.label + '.');
      if (field.type === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !Number.isFinite(Date.parse(text)))) throw Error('Check ' + field.label + '.');
      if (field.type === 'url' && !/^https?:\/\//i.test(text)) throw Error('Check ' + field.label + '.');
      details[field.key] = text;
    }
    return details;
  }
  function imageType(bytes) {
    if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
    if ([137,80,78,71,13,10,26,10].every((value, i) => bytes[i] === value)) return 'image/png';
    if (String.fromCharCode(...bytes.slice(0,4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8,12)) === 'WEBP') return 'image/webp';
    return '';
  }
  async function saveRecord(collection, id, options) {
    const admin = await currentAdmin();
    if (!admin) return result({ error: 'Sign in with an authorized casting admin account.' }, 401);
    let input, uploads = [];
    if (options.body instanceof FormData) {
      const body = options.body;
      try { input = JSON.parse(body.get('record')); } catch { return result({ error: 'Invalid entry.' }, 400); }
      for (const [key, value] of body) if (key !== 'record' && value instanceof File && value.size) uploads.push([key, value]);
    } else {
      try { input = JSON.parse(options.body || '{}'); } catch { return result({ error: 'Invalid entry.' }, 400); }
    }
    if (!input || !Number.isSafeInteger(input.revision) || input.revision < 0 || !input.fields) return result({ error: 'Invalid revision or fields.' }, 400);
    const fieldRules = {
      talents: { name: 90, kind: 80, city: 90 },
      stories: { title: 160, desc: 1200 },
      notices: { title: 160, type: ['Casting call','Workshop'], detail: 300, body: 3000, deadline: 10, status: ['Open','Closed'] }
    };
    if (!fieldRules[collection]) return result({ error: 'Unknown collection.' }, 404);
    const fields = {};
    for (const [key, rule] of Object.entries(fieldRules[collection])) {
      const value = input.fields[key];
      if (typeof value !== 'string' || !value.trim() || (Array.isArray(rule) ? !rule.includes(value) : value.trim().length > rule)) return result({ error: 'Check the ' + key + ' field.' }, 400);
      fields[key] = value.trim();
    }
    const newTalent = collection === 'talents' && /^talent-[a-f0-9-]{36}$/.test(id) && input.revision === 0;
    if (collection === 'talents' && id.startsWith('talent-')) {
      const about = input.fields.about || '', portraitUrl = input.fields.portraitUrl || '';
      if (typeof about !== 'string' || about.length > 2000 || typeof portraitUrl !== 'string' || portraitUrl.length > 2048) return result({ error: 'Check the portrait URL and biography length.' }, 400);
      fields.about = about.trim(); fields.portraitUrl = portraitUrl.trim();
      if (fields.portraitUrl) { try { const url = new URL(fields.portraitUrl); if (url.protocol !== 'https:' || url.username || url.password) throw Error(); fields.portraitUrl = url.href; } catch { return result({ error: 'Enter an HTTPS image URL.' }, 400); } }
    }
    if (collection === 'notices') {
      const date = new Date(fields.deadline + 'T00:00:00Z');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fields.deadline) || !Number.isFinite(+date) || date.toISOString().slice(0,10) !== fields.deadline) return result({ error: 'Choose a valid deadline.' }, 400);
      fields.date = fields.deadline.slice(-2); fields.month = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'][date.getUTCMonth()] + ' ' + date.getUTCFullYear(); fields.open = fields.status === 'Open';
    }
    let details = null;
    if (collection === 'talents' && input.registration) {
      const { data: previous, error } = await client.from('talent_registration').select('details').eq('talent_id', id).maybeSingle();
      if (error) return result({ error: error.message }, 400);
      const wasComplete = previous?.details?.accuracy === true && previous?.details?.visibility === true;
      try { details = validateRegistration(input.registration, newTalent || wasComplete); }
      catch (error) { return result({ error: error.message }, 400); }
    } else if (newTalent) return result({ error: 'Complete the registration form.' }, 400);
    const { data: changed, error: saveError } = await client.rpc('save_content_edit', {
      p_collection: collection, p_item_id: id, p_fields: fields, p_expected_revision: input.revision
    });
    if (saveError) return result({ error: saveError.message || 'Save failed.' }, 400);
    if (!changed) return result({ error: 'This record changed in another session. Reload the panel before saving.' }, 409);
    if (details) {
      const { error } = await client.from('talent_registration').upsert({ talent_id: id, details }, { onConflict: 'talent_id' });
      if (error) return result({ error: error.message }, 400);
    }
    const photoNames = {};
    for (const [slot, file] of uploads) {
      if (!registrationFields().some(field => field.type === 'file' && field.key === slot) || file.size > 1_500_000) return result({ error: 'Each photograph must be under 1.5 MB.' }, 400);
      const bytes = new Uint8Array(await file.arrayBuffer()), mime = imageType(bytes);
      if (!mime) return result({ error: 'Choose a JPEG, PNG or WebP photograph.' }, 400);
      const path = id + '/' + slot;
      const uploaded = await client.storage.from('talent-photos').upload(path, bytes, { contentType: mime, upsert: true });
      if (uploaded.error) return result({ error: uploaded.error.message }, 400);
      const saved = await client.from('talent_photos').upsert({ talent_id: id, slot, filename: file.name.slice(0,200), mime, object_path: path }, { onConflict: 'talent_id,slot' });
      if (saved.error) return result({ error: saved.error.message }, 400);
      photoNames[slot] = file.name.slice(0,200);
    }
    return result({ revision: input.revision + 1, ...(details ? { registration: details } : {}), ...(uploads.length ? { photos: photoNames } : {}) });
  }
  window.castingApi = async (path, options = {}) => {
    try {
      if (path === '/catalog') {
        const data = await readCatalog(null);
        return result(data);
      }
      const admin = await currentAdmin();
      if (!admin) return result({ error: 'Sign in with an authorized casting admin account.' }, 401);
      if (path === '/api/admin/verify' && (!options.method || options.method === 'GET')) {
        return result({ authorized: true });
      }
      if (path === '/api/admin' && (!options.method || options.method === 'GET')) return result(await readCatalog(admin));
      const match = path.match(/^\/api\/admin\/(talents|stories|notices)\/([a-z0-9-]+)$/);
      if (match && options.method === 'PUT') return await saveRecord(match[1], match[2], options);
      return result({ error: 'Unknown operation.' }, 404);
    } catch (error) {
      return result({ error: error?.message || 'Could not access Supabase content.' }, 503);
    }
  };
})();
