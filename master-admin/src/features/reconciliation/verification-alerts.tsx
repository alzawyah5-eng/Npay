'use client';
import {useEffect,useState} from 'react';
import {adminRequest} from '../accounts/api';

type Alert = {id:string; reason:string; observedAt:string};
export function VerificationAlerts(){
  const [alerts,setAlerts]=useState<Alert[]>([]);
  const [unavailable,setUnavailable]=useState(false);
  useEffect(()=>{
    let active=true;
    let timer:ReturnType<typeof setTimeout>;
    async function refresh(){
      try {
        const data=await adminRequest<{alerts:Alert[]}>('payout-verification/alerts');
        if(active){setAlerts(data.alerts);setUnavailable(false);}
      } catch {if(active)setUnavailable(true);}
      if(active)timer=setTimeout(refresh,60000);
    }
    void refresh();
    return ()=>{active=false;clearTimeout(timer);};
  },[]);
  if(!alerts.length&&!unavailable)return null;
  return <section aria-live="polite"><h2>Payout verification alerts</h2>
    {unavailable&&<p>Could not refresh payout alerts.</p>}
    {alerts.length>0&&<ul>{alerts.map(a=><li key={a.id}>{a.id} · {a.reason.replaceAll('_',' ').toLowerCase()} · {new Date(a.observedAt).toLocaleString()}</li>)}</ul>}
  </section>;
}
