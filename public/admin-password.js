(()=>{
const byId=id=>document.getElementById(id),form=byId('password-form');
let setup=false,busy=false;
function status(message){byId('auth-status').textContent=message;}
async function initialize(){
  try {
    const response=await fetch('/api/admin/session',{cache:'no-store'});
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'Sign in with the site owner’s ChatGPT account first.');
    setup=!data.configured;
    byId('auth-title').textContent=setup?'Set an admin password.':'Enter your admin password.';
    byId('auth-copy').textContent=setup?'Create the password that will protect this panel.':'Sign in with the site owner’s ChatGPT account and enter the admin password.';
    byId('password-label').textContent=setup?'New admin password':'Admin password';
    byId('password').autocomplete=setup?'new-password':'current-password';
    byId('confirmation-label').hidden=!setup;byId('confirmation').hidden=!setup;byId('confirmation').required=setup;
    byId('password-submit').textContent=setup?'Set password':'Sign in';
    byId('setup-note').hidden=!setup;form.hidden=false;
    byId('password').focus();
  } catch(error){byId('auth-title').textContent='Sign-in required.';byId('auth-copy').textContent=error.message;}
}
form.addEventListener('submit',async event=>{
  event.preventDefault();if(busy)return;
  const password=byId('password').value;
  const confirmation=byId('confirmation').value;
  if(setup&&password!==confirmation){status('The passwords do not match.');byId('confirmation').focus();return;}
  if(setup&&(password.length<14||password.trim().length<14)){status('Choose a unique password with at least 14 characters.');byId('password').focus();return;}
  busy=true;const button=byId('password-submit');button.disabled=true;status(setup?'Setting password…':'Signing in…');
  try {
    const response=await fetch('/api/admin/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password,confirmation})});
    const data=await response.json();if(!response.ok)throw Error(data.error||'Could not sign in.');
    window.location.assign('/admin');
  } catch(error){status(error.message);button.disabled=false;busy=false;}
});
initialize();
})();
