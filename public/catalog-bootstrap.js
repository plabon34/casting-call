(async function () {
  try {
    const response = await fetch(window.castingApiUrl('/catalog'), { headers: { apikey: window.CASTING_SUPABASE_KEY } });
    if (!response.ok) throw new Error('Catalog request failed');
    const catalog = await response.json();
    window.castingCatalog = { ...window.castingCatalog, ...catalog, canManage: true };
  } catch (error) {
    console.info('Using the bundled casting directory until the Supabase API is ready.');
  }
  const app = document.createElement('script');
  app.src = './app.js';
  document.body.append(app);
})();
