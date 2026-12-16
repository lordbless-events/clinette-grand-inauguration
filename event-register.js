/* Clinette V2.4: shared RSVP/quiz register and private host access.
   No event design, programme, countdown, image or audio logic is changed. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const value = id => $(id).value.trim();
  const cfg = window.CLINETTE_REGISTER_CONFIG || {};
  const invite = window.INVITE_CONFIG;
  const dialog = $('hostRegisterDialog');
  let guest = null, host = null;
  let active = false, generation = 0, poll = null, reading = false, readGeneration = -1;
  let logoutPromise = Promise.resolve();
  let codeToken = null, backupMode = false;
  function setLoginMode(backup) {
    backupMode=backup; $("hostCodeLabel").hidden=backup; $("hostCode").disabled=backup; $("hostCode").required=!backup;
    $("hostBackupFields").hidden=!backup;
    for (const id of ["hostEmail","hostPassword"]) { $(id).disabled=!backup; $(id).required=backup; }
    $("hostBackupToggle").textContent=backup?"Use four-character code":"Administrator backup login";
  }
  $("hostBackupToggle").addEventListener("click",()=>{if($('hostLoginForm').querySelector('button[type=submit]').disabled)return;setLoginMode(!backupMode); $("hostLoginFeedback").textContent="";});

  const usableKey = key => typeof key === 'string' && (key.startsWith('sb_publishable_') || key.startsWith('eyJ'));
  function publicKeyOnly(key) {
    if (!usableKey(key)) return false;
    if (key.startsWith('sb_publishable_')) return true;
    // Reject a service-role JWT if pasted accidentally. Only the legacy anon JWT is allowed.
    try {
      const token = key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(atob(token)).role === 'anon';
    } catch { return false; }
  }
  const ready = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(cfg.supabaseUrl || '') && publicKeyOnly(cfg.supabaseKey) && window.supabase && typeof window.supabase.createClient === 'function';
  function clients() {
    if (!ready) throw new Error('Register connection is unavailable');
    if (!guest) guest = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'clinette2026-guest'}});
    if (!host) host = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {auth:{persistSession:false,autoRefreshToken:true,detectSessionInUrl:false,storageKey:'clinette2026-host'}});
  }
  function normalisePhone(raw) {
    if (typeof raw !== 'string' || raw.length > 40 || !/^\s*\+?[0-9() .-]+\s*$/.test(raw)) throw new Error('Enter a valid phone number.');
    let phone = raw.replace(/[^0-9+]/g,'');
    if (/^00[1-9][0-9]{7,14}$/.test(phone)) phone = '+' + phone.slice(2);
    else if (/^0[0-9]{9}$/.test(phone)) phone = '+233' + phone.slice(1);
    else if (/^233[0-9]{9}$/.test(phone)) phone = '+' + phone;
    else if (/^[1-9][0-9]{8}$/.test(phone)) phone = '+233' + phone;
    if (!/^\+[1-9][0-9]{7,14}$/.test(phone) || (phone.startsWith('+233') && !/^\+233[1-9][0-9]{8}$/.test(phone))) throw new Error('Use a Ghanaian phone number or include your international country code.');
    return phone;
  }
  function checkText(text, max, label, required=true) {
    if ((required && !text) || text.length > max) throw new Error(`${label}: ${required ? 'enter 1 to' : 'use at most'} ${max} characters.`);
    return text;
  }
  function readRsvp(prefix) {
    if (prefix === 'hostManual') return {
      p_name:checkText(value('hostManualName'),120,'Name'), p_phone:normalisePhone(value('hostManualPhone')),
      p_attendance:value('hostManualAttendance'),p_message:checkText(value('hostManualMessage'),1000,'Message',false)
    };
    const attending = document.querySelector('input[name="attending"]:checked');
    if (!attending) throw new Error('Select your attendance response.');
    return {p_name:checkText(value('guestName'),120,'Name'),p_phone:normalisePhone(value('guestPhone')),
      p_attendance:attending.value,p_message:checkText(value('guestMessage'),1000,'Message',false)};
  }
  function readQuiz() {
    const q1 = document.querySelector('input[name="q1Choice"]:checked');
    const q2 = document.querySelector('input[name="q2Choice"]:checked');
    if (!q1 || !q2) throw new Error('Please answer all four questions.');
    return {p_name:checkText(value('quizName'),120,'Name'),p_phone:normalisePhone(value('quizPhone')),
      p_q1:q1.value,p_q2:q2.value,p_q3:checkText(value('q3Answer'),120,'Question 3'),p_q4:checkText(value('q4Answer'),120,'Question 4')};
  }
  async function rpc(client, functionName, args={}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(),12000);
    try {
      const {data,error} = await client.rpc(functionName,args).abortSignal(controller.signal);
      if (error) throw new Error(error.message || 'Request failed');
      return data;
    } finally { clearTimeout(timer); }
  }
  async function save(client, type, record) {
    const result = await rpc(client, type==='rsvp'?'clinette2026_save_rsvp':'clinette2026_save_quiz',record);
    if (result !== true) throw new Error('No registration acknowledgement received');
  }
  function message(type, r) {
    if (type==='rsvp') return ['CLINETTE GRAND INAUGURATION RSVP','Name: '+r.p_name,'Phone: '+r.p_phone,'Response: '+r.p_attendance,'Goodwill: '+r.p_message].join('\n');
    return ['CLINETTE HERITAGE QUIZ','Name: '+r.p_name,'Phone: '+r.p_phone,'Q1: '+r.p_q1,'Q2: '+r.p_q2,'Q3: '+r.p_q3,'Q4: '+r.p_q4].join('\n');
  }
  function setGuestFeedback(type,text) {
    const feedback = $(type+'Feedback');
    feedback.textContent = text;
    feedback.classList.remove('hidden');
  }
  async function submitGuest(event,type) {
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector('button[type="submit"]');
    if (button.disabled) return;
    const link = $(type+'WhatsAppFallback');
    link.classList.add('hidden');
    link.removeAttribute('href');
    let record;
    try { record = type==='rsvp' ? readRsvp() : readQuiz(); }
    catch (error) { setGuestFeedback(type,error.message); return; }
    const whatsappUrl = `https://wa.me/${invite.rsvpContacts[0].whatsappRaw}?text=${encodeURIComponent(message(type,record))}`;
    link.href = whatsappUrl;
    button.disabled = true;
    try {
      setGuestFeedback(type,'Saving your response securely…');
      clients();
      await save(guest,type,record);
      setGuestFeedback(type,'Your response has been registered. WhatsApp will open; please press Send to notify the host.');
      link.textContent = 'Open WhatsApp to notify the host';
      link.classList.remove('hidden');
      // Preserve the original WhatsApp hand-off, but only after confirmed storage.
      window.location.assign(whatsappUrl);
    } catch (error) {
      console.warn('Central registration not confirmed:',error.message);
      setGuestFeedback(type,'We could not confirm that your response was saved. Please retry, or send via WhatsApp so the host can add it manually.');
      link.textContent = 'Send via WhatsApp instead';
      link.classList.remove('hidden');
    } finally { button.disabled = false; }
  }
  window.ClinetteRegister = {submitRsvp:event=>submitGuest(event,'rsvp'),submitQuiz:event=>submitGuest(event,'quiz')};

  // Host data is obtained only through the authorised server-side RPC.
  const dateFmt = new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Accra',dateStyle:'medium',timeStyle:'short'});
  function formatDate(v) { try{return dateFmt.format(new Date(v));}catch{return '';}}
  function rows(target,records,columns) {
    const body = $(target);
    body.replaceChildren();
    if (!records.length) {
      const tr=document.createElement('tr'),td=document.createElement('td');
      td.colSpan=columns.length;td.textContent='No responses yet.';tr.append(td);body.append(tr);return;
    }
    const fragment=document.createDocumentFragment();
    for (const record of records) {
      const tr=document.createElement('tr');
      for (const col of columns) {
        const td=document.createElement('td');
        td.textContent=col==='updated_at'?formatDate(record[col]):String(record[col]??'');
        tr.append(td);
      }
      fragment.append(tr);
    }
    body.append(fragment);
  }
  function clearDashboard() {
    for (const id of ['hostTotal','hostAttending','hostDeclined','hostQuizTotal']) $(id).textContent='0';
    $('hostRsvpRows').replaceChildren();$('hostQuizRows').replaceChildren();
    $('hostSyncStatus').textContent='';$('hostManualFeedback').textContent='';$('hostManualForm').reset();
  }
  function renderDashboard(data) {
    if (!data || !Array.isArray(data.rsvps) || !Array.isArray(data.quizzes)) throw new Error('Unexpected register response');
    $('hostTotal').textContent=data.rsvps.length;
    $('hostAttending').textContent=data.rsvps.filter(x=>x.attendance==='Attending').length;
    $('hostDeclined').textContent=data.rsvps.filter(x=>x.attendance==='Unable to Attend').length;
    $('hostQuizTotal').textContent=data.quizzes.length;
    rows('hostRsvpRows',data.rsvps,['guest_name','phone','attendance','message','source','updated_at']);
    rows('hostQuizRows',data.quizzes,['guest_name','phone','q1','q2','q3','q4','updated_at']);
    $('hostSyncStatus').textContent='Last updated: '+formatDate(data.as_of)+' GMT · Refreshes every 10 seconds';
  }
  async function refresh() {
    if (!active || (reading && readGeneration===generation)) return;
    const run=generation;
    reading=true;readGeneration=run;
    $('hostRefreshBtn').disabled=true;
    try {
      const data=codeToken ? await rpc(guest,'clinette2026_code_register',{p_token:codeToken}) : await rpc(host,'clinette2026_host_register');
      if (active && generation===run && dialog.open) renderDashboard(data);
    } catch(error) {
      if (active && generation===run) $('hostSyncStatus').textContent='Refresh failed. Displayed figures may be out of date. Refresh or sign in again.';
    } finally {
      if (readGeneration===run) {reading=false;$('hostRefreshBtn').disabled=false;}
    }
  }
  function endSession(messageText='') {
    const oldToken=codeToken; codeToken=null;
    if(oldToken && guest) rpc(guest,'clinette2026_code_logout',{p_token:oldToken}).catch(()=>{});
    generation++;active=false;reading=false;readGeneration=-1;
    if (poll) clearInterval(poll);poll=null;
    clearDashboard();$('hostDashboard').hidden=true;$('hostLoginForm').hidden=false;
    $('hostLoginForm').reset();setLoginMode(false);$('hostLoginFeedback').textContent=messageText;
    $('hostLoginForm').querySelector('button[type=submit]').disabled=false;
    $('hostManualForm').querySelector('button[type=submit]').disabled=false;
    $('hostRefreshBtn').disabled=false;
    if (host) logoutPromise=logoutPromise.then(()=>host.auth.signOut({scope:'local'})).catch(()=>{});
    return logoutPromise;
  }
  $('hostAccessBtn').addEventListener('click',()=>{
    if (!dialog.open) dialog.showModal();
    $('hostLoginFeedback').textContent=ready?'':'Host register is not connected yet. Please contact the event administrator.';
    $('hostLoginForm').querySelector('button[type=submit]').disabled=!ready;
  });
  $('hostCloseBtn').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>endSession());
  $('hostLogoutBtn').addEventListener('click',()=>endSession('Signed out.'));
  $('hostRefreshBtn').addEventListener('click',refresh);
  $('hostLoginForm').addEventListener('submit',async e=>{
    e.preventDefault();
    const button=e.target.querySelector('button[type=submit]');
    if(button.disabled)return;
    button.disabled=true;
    const run=++generation;
    $('hostLoginFeedback').textContent='Signing in…';
    const useBackup=backupMode, email=value('hostEmail'), password=$('hostPassword').value, code=$('hostCode').value;
    try {
      clients();await logoutPromise;
      if(generation!==run||!dialog.open)return;
      let register;
      if(useBackup){
        const {data,error}=await host.auth.signInWithPassword({email,password});
        $('hostPassword').value='';
        if(generation!==run||!dialog.open){if(data?.session) await host.auth.signOut({scope:'local'});return;}
        if(error||!data?.session)throw new Error('Sign-in unsuccessful');
        register=await rpc(host,'clinette2026_host_register');
      }else{
        const result=await rpc(guest,'clinette2026_code_login',{p_code:code});
        $('hostCode').value='';
        if(generation!==run||!dialog.open){
          if(result?.token) rpc(guest,'clinette2026_code_logout',{p_token:result.token}).catch(()=>{});
          return;
        }
        if(!result?.ok || !result.token){
          $('hostLoginFeedback').textContent=result?.message||'Access unavailable.';
          return;
        }
        codeToken=result.token;
        register=await rpc(guest,'clinette2026_code_register',{p_token:codeToken});
      }
      if(generation!==run||!dialog.open)return;
      renderDashboard(register);
      active=true;$('hostLoginForm').hidden=true;$('hostDashboard').hidden=false;$('hostLoginFeedback').textContent='';
      poll=setInterval(refresh,10000);
    } catch(error) {
      if(generation===run) await endSession('Access unavailable. Check your host login and register connection.');
    } finally {if(generation===run){button.disabled=false;$('hostPassword').value='';$('hostCode').value='';}}
  });
  $('hostManualForm').addEventListener('submit',async e=>{
    e.preventDefault();if(!active)return;
    const button=e.target.querySelector('button[type=submit]');
    if(button.disabled)return;
    const run=generation;
    const status=$('hostManualFeedback');
    let record;
    try{record=readRsvp('hostManual');}catch(error){status.textContent=error.message;return;}
    button.disabled=true;status.textContent='Saving…';
    try {
      if(codeToken){
        const result=await rpc(guest,'clinette2026_code_manual_rsvp',{p_token:codeToken,...record});
        if(result!==true)throw new Error('Save not acknowledged');
      }else await save(host,'rsvp',record);
      if(active&&generation===run){e.target.reset();status.textContent='Response saved. An existing entry with this phone number has been updated rather than duplicated.';await refresh();}
    } catch(error) {if(active&&generation===run)status.textContent='Save not confirmed. Please retry.';}
    finally {if(generation===run)button.disabled=false;}
  });
  for (const [id,max] of Object.entries({guestName:120,guestPhone:40,guestMessage:1000,quizName:120,quizPhone:40,q3Answer:120,q4Answer:120})) $(id).maxLength=max;
})();
