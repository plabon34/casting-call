(function () {
  const client = window.supabase.createClient(window.CASTING_SUPABASE_URL, window.CASTING_SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  const apiRoot = window.CASTING_SUPABASE_URL + '/functions/v1/casting-api';
  window.castingSupabase = client;
  window.castingApiUrl = path => apiRoot + path;
  window.castingApi = async (path, options = {}) => {
    const { data: { session } } = await client.auth.getSession();
    const headers = new Headers(options.headers || {});
    headers.set('apikey', window.CASTING_SUPABASE_KEY);
    if (session?.access_token) headers.set('Authorization', 'Bearer ' + session.access_token);
    return fetch(apiRoot + path, { ...options, headers });
  };
})();
