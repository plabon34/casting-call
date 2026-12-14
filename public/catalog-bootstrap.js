(async function () {
  try {
    const response = await window.castingApi('/catalog');
    if (!response.ok) throw new Error('Catalog request failed');
    const catalog = await response.json();
    window.castingCatalog = { ...window.castingCatalog, ...catalog, canManage: true };
  } catch (error) {
    console.info('Using the bundled casting directory until the Supabase API is ready.');
  }
  const app = document.createElement('script');
  app.src = './app.js?v=carousel-control-layout-4';
  document.body.append(app);
})();
