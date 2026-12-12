const byId = id => document.getElementById(id);
const fields = {
  talents: [['name','Stage name',90],['kind','Role',80],['city','Base city',90]],
  stories: [['title','Headline',160],['desc','Summary',1200]],
  notices: [['title','Title',160],['type','Category',['Casting call','Workshop']],['detail','Listing summary',300],['body','Details',3000],['deadline','Deadline','date'],['status','Status',['Open','Closed']]]
};
const labels={talents:'Talent profile',stories:'Magazine story',notices:'Casting notice'};
let catalog, collection='talents', selected, dirty=false, saving=false;
const form=document.querySelector('form');
function status(text) {byId('status').textContent=text;}
function discard() {return !saving && (!dirty || window.confirm('Discard your unsaved changes?'));}
function renderList() {
  const query=byId('search').value.trim().toLowerCase();
  const list=byId('list');
  list.replaceChildren();
  for(const record of catalog[collection]) {
    const name=record.name || record.title;
    if(!name.toLowerCase().includes(query)) continue;
    const button=document.createElement('button');
    button.type='button';button.textContent=name;button.setAttribute('aria-current',String(record.id===selected?.id));
    button.onclick=()=>{if(discard()) edit(record);};
    list.append(button);
  }
  if(!list.children.length) list.textContent='No matching records.';
  byId('add').hidden=collection==='stories';
  byId('add').textContent=collection==='talents'?'New talent':'New notice';
}
function edit(record) {
  selected=record;dirty=false;
  byId('heading').textContent=record.isNew?byId('add').textContent:labels[collection];
  byId('fields').replaceChildren();
  const editableFields=[...fields[collection]];
  if(collection==='talents' && record.id.startsWith('talent-')) {
    editableFields.push(['portraitUrl','Portrait URL (optional, HTTPS)','url'],['about','Biography (optional)',2000]);
  }
  for(const [key,title,rule] of editableFields) {
    const wrap=document.createElement('div'), label=document.createElement('label');
    label.htmlFor='field-'+key;label.textContent=title;
    const control=document.createElement(Array.isArray(rule)?'select':rule>250?'textarea':'input');
    if(Array.isArray(rule)) rule.forEach(value=>control.add(new Option(value,value)));
    else if(rule==='date' || rule==='url') control.type=rule;
    else control.maxLength=rule;
    control.id=label.htmlFor;control.name=key;control.required=!['portraitUrl','about'].includes(key);
    let value=record[key] ?? '';
    if(key==='deadline' && !value && record.month) {
      const [month,year]=record.month.split(' ');
      const index='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ').indexOf(month)+1;
      value=year+'-'+String(index).padStart(2,'0')+'-'+record.date.padStart(2,'0');
    }
    control.value=value;wrap.append(label,control);byId('fields').append(wrap);
  }
  byId('save').textContent=record.isNew?(collection==='talents'?'Publish talent':'Publish notice'):'Save changes';
  byId('save').disabled=true;renderList();status('');
}
function switchCollection(kind) {
  collection=kind;byId('search').value='';
  document.querySelectorAll('[data-kind]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.kind===kind)));
  edit(catalog[kind][0]);
}
document.querySelector('nav').onclick=e=>{const kind=e.target.closest('button')?.dataset.kind;if(kind && catalog && discard())switchCollection(kind);};
byId('search').oninput=renderList;
byId('add').onclick=()=>{
  if(!discard())return;
  byId('search').value='';
  const record=collection==='talents'?{id:'talent-'+crypto.randomUUID()}:{id:'notice-'+crypto.randomUUID(),type:'Casting call',status:'Open'};
  edit({...record,isNew:true});
  byId('fields').querySelector('input').focus();
};
form.oninput=()=>{dirty=true;byId('save').disabled=saving;status('Unsaved changes');};
window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
form.onsubmit=async event=>{
  event.preventDefault();if(saving || !dirty)return;
  const values=Object.fromEntries(new FormData(form));
  saving=true;byId('save').disabled=true;
  for(const control of byId('fields').querySelectorAll('input,textarea,select'))control.disabled=true;
  status('Saving…');
  try {
    const response=await fetch('/api/admin/'+collection+'/'+encodeURIComponent(selected.id),{
      method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({fields:values,revision:selected.revision||0})
    });
    const data=await response.json();if(!response.ok)throw Error(data.error||'Save failed.');
    if(selected.isNew){delete selected.isNew;catalog[collection].unshift(selected);}
    Object.assign(selected,values,{revision:data.revision});edit(selected);status('Saved to the site.');
  } catch(error){status(error.message);}
  finally{saving=false;byId('save').disabled=!dirty;for(const control of byId('fields').querySelectorAll('input,textarea,select'))control.disabled=false;}
};
(async()=>{
  try{const response=await fetch('/api/admin');if(!response.ok)throw Error('Could not load the panel. Sign in as the site owner and reload.');
    catalog=await response.json();switchCollection(collection);document.querySelector('.desk').hidden=false;
  }catch(error){status(error.message);}
})();
