(function () {
  const form = document.getElementById('admin-login-form');
  const status = document.getElementById('login-status');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true; status.textContent = 'Signing in…';
    try {
      const { error } = await window.castingSupabase.auth.signInWithPassword({
        email: form.elements.email.value.trim(), password: form.elements.password.value
      });
      if (error) throw error;
      const response = await window.castingApi('/api/admin/verify');
      if (!response.ok) {
        const data = await response.json();
        if (response.status === 401) await window.castingSupabase.auth.signOut();
        throw new Error(data.error || 'This account is not authorized for the admin panel.');
      }
      window.location.assign('./admin.html');
    } catch (error) { status.textContent = error.message || 'Could not sign in. Try again.'; }
    finally { button.disabled = false; }
  });
})();
