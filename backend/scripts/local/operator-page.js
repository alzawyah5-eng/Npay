const byId=id=>document.getElementById(id);
let invitation=new URLSearchParams(location.hash.slice(1)).get('invite'),session;
history.replaceState(null,'','/');
const go=byId('go'),status=byId('status');
let expiryTimer;
function feedback(message, error=false){
  status.dataset.error=String(error);
  status.textContent=message;
}
function showSignIn(message, error=false){
  clearTimeout(expiryTimer);
  session=null;
  byId('session').hidden=true;
  go.hidden=false;
  byId('heading').textContent='Operator sign-in';
  document.title='Npay operator sign-in';
  byId('guidance').textContent='Use your enrolled passkey to access your operator session.';
  feedback(message,error);
  go.focus();
}
if(invitation){
  byId('heading').textContent='Enroll your passkey';
  document.title='Enroll your passkey | Npay';
  byId('guidance').textContent='Use your own Windows Hello profile or security key to enroll your named operator account.';
  go.textContent='Enroll passkey';
}
async function post(path,body){
  const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',credentials:'omit'});
  if(!r.ok)throw Error('The request was declined. Check the invitation or try signing in again.');
  return r.json();
}
go.onclick=async()=>{
  go.disabled=true;
  go.dataset.working='true';
  go.textContent='Waiting for your passkey…';
  feedback('');
  try{
    if(!window.PublicKeyCredential?.parseCreationOptionsFromJSON||!PublicKeyCredential.parseRequestOptionsFromJSON)throw Error('Open this page in a current version of Microsoft Edge or Chrome.');
    const action=invitation?'enroll':'login';
    const {options,ceremony}=await post('/'+action+'/options',invitation?{invitation}:{});
    const credential=invitation
      ?await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(options)})
      :await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options)});
    const result=await post('/'+action+'/finish',{ceremony,response:credential.toJSON()});
    if(invitation){
      invitation=null;
      showSignIn('Enrollment complete. You can now sign in.');
    }else{
      session=result;go.hidden=true;byId('session').hidden=false;
      byId('heading').textContent='Operator session';
      document.title='Operator session | Npay';
      byId('guidance').textContent='Copy your session token and return to the dashboard to continue.';
      byId('role').textContent=session.role;
      byId('expires').textContent=new Date(session.expiresAt).toLocaleTimeString();
      feedback('Session active.');
      expiryTimer=setTimeout(()=>showSignIn('Session expired. Sign in again.'), Math.max(0,Date.parse(session.expiresAt)-Date.now()));
      byId('copy').focus();
    }
  }catch(e){feedback(e.name==='NotAllowedError'?'Passkey verification was cancelled or timed out. Try again when you’re ready.':e.message,true);}
  finally{
    go.disabled=false;
    go.dataset.working='false';
    go.textContent=invitation?'Enroll passkey':'Sign in with a passkey';
    if(!go.hidden)go.focus();
  }
};
byId('copy').onclick=async()=>{
  if(!session||Date.parse(session.expiresAt)<=Date.now()){showSignIn('Session expired. Sign in again.');return;}
  try{await navigator.clipboard.writeText(session.token);feedback('Token copied.');}catch{feedback('Allow clipboard access in this browser to copy the token.',true);}
};
byId('logout').onclick=async()=>{
  if(!session)return;
  const current=session;
  byId('logout').disabled=true;
  try{await post('/logout',{token:current.token});if(session===current)showSignIn('Signed out.');}
  catch{if(session===current)feedback('Sign-out could not be confirmed. Try again.',true);}
  finally{byId('logout').disabled=false;}
};
