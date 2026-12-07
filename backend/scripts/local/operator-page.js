const byId=id=>document.getElementById(id);
let invitation=new URLSearchParams(location.hash.slice(1)).get('invite'),session;
history.replaceState(null,'','/');
const go=byId('go'),status=byId('status');
if(invitation){
  byId('heading').textContent='Enroll your passkey';
  byId('guidance').textContent='Use your own Windows Hello profile or security key to enroll your named operator account.';
  go.textContent='Enroll passkey';
}
async function post(path,body){
  const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',credentials:'omit'});
  if(!r.ok)throw Error('The request was declined. Check the invitation or try signing in again.');
  return r.json();
}
go.onclick=async()=>{
  go.disabled=true;status.textContent='';
  try{
    if(!window.PublicKeyCredential?.parseCreationOptionsFromJSON||!PublicKeyCredential.parseRequestOptionsFromJSON)throw Error('Open this page in a current version of Microsoft Edge or Chrome.');
    const action=invitation?'enroll':'login';
    const {options,ceremony}=await post('/'+action+'/options',invitation?{invitation}:{});
    const credential=invitation
      ?await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(options)})
      :await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options)});
    const result=await post('/'+action+'/finish',{ceremony,response:credential.toJSON()});
    if(invitation){
      invitation=null;byId('heading').textContent='Operator sign-in';byId('guidance').textContent='Your passkey is enrolled.';
      go.textContent='Sign in with a passkey';status.textContent='Enrollment complete.';
    }else{
      session=result;go.hidden=true;byId('session').hidden=false;
      byId('guidance').textContent='You are signed in to the Npay sandbox.';
      byId('details').textContent='Role '+session.role+' · Expires '+new Date(session.expiresAt).toLocaleTimeString();
      status.textContent='Session active.';
    }
  }catch(e){status.textContent=e.name==='NotAllowedError'?'Passkey verification was cancelled or timed out.':e.message;}
  finally{go.disabled=false;}
};
byId('copy').onclick=async()=>{
  if(!session||Date.parse(session.expiresAt)<=Date.now()){status.textContent='Session expired. Sign in again.';return;}
  try{await navigator.clipboard.writeText(session.token);status.textContent='Token copied.';}catch{status.textContent='Allow clipboard access in this browser to copy the token.';}
};
byId('logout').onclick=async()=>{
  if(!session)return;
  try{await post('/logout',{token:session.token});session=null;byId('session').hidden=true;go.hidden=false;byId('guidance').textContent='Use your enrolled passkey to sign in.';status.textContent='Signed out.';}
  catch{status.textContent='Sign-out could not be confirmed. Try again.';}
};
