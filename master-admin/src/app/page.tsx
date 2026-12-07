'use client';
import {FormEvent,useEffect,useState} from 'react';
import {Account,adminRequest} from '../features/accounts/api';
import {OnboardingForm} from '../features/agents/onboarding-form';
import {VerificationAlerts} from '../features/reconciliation/verification-alerts';
import {FinxplorDrafts} from '../features/transfers/finxplor-drafts';

export default function Dashboard(){
  const [admin,setAdmin]=useState<Account|null>(null),[agent,setAgent]=useState<Account|null>(null);
  const [busy,setBusy]=useState(true),[error,setError]=useState('');
  const [addingAgent,setAddingAgent]=useState(false);
  useEffect(()=>{
    let current=true;
    (async()=>{
      try{
        const actor=await adminRequest<Account>('me');
        const result=await adminRequest<{agent:Account|null}>('agent');
        if(current){setAdmin(actor);setAgent(result.agent);}
      } catch(e){if(current&&(e as {status?:number}).status!==401)setError((e as Error).message);}
      finally{if(current)setBusy(false);}
    })();
    return ()=>{current=false;};
  },[]);
  async function login(event:FormEvent<HTMLFormElement>){
    event.preventDefault();const fields=new FormData(event.currentTarget);
    setBusy(true);setError('');
    try {
      const session=await adminRequest<{principal:Account}>('login',{email:fields.get('email'),password:fields.get('password')});
      const result=await adminRequest<{agent:Account|null}>('agent');
      setAdmin(session.principal);setAgent(result.agent);
    } catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  async function logout(){
    setBusy(true);setError('');
    try{await adminRequest('logout',{});setAddingAgent(false);setAdmin(null);setAgent(null);}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  return <><header><a href="/" className="brand">Npay</a><span className="division">Master admin</span>
    {admin&&<button className="quiet" disabled={busy} onClick={logout}>Sign out</button>}</header>
    <main><section className="panel"><h1>{admin?'Your agent':'Admin sign in'}</h1>
      {admin?<><p className="context">Signed in as {admin.name}</p><VerificationAlerts/>
        {agent?<dl aria-live="polite"><dt>Full name</dt><dd>{agent.name}</dd><dt>Email address</dt><dd>{agent.email}</dd></dl>:<>
          <p>No agent added yet.</p>
          <button type="button" className="primary" onClick={()=>setAddingAgent(true)}>Add agent</button>
          {addingAgent&&<OnboardingForm onDismiss={()=>setAddingAgent(false)} onCreated={record=>{setAgent(record);setAddingAgent(false);}}/>}
        </>}<FinxplorDrafts/></>:
        <form onSubmit={login}><label>Email<input name="email" type="email" required autoComplete="username"/></label>
        <label>Password<input name="password" type="password" required autoComplete="current-password"/></label>
        <button className="primary" disabled={busy}>Sign in</button></form>}
      {error&&<p className="error" role="alert">{error}</p>}
    </section></main></>;
}
