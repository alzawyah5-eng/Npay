'use client';
import {useEffect, useState} from 'react';
import {adminRequest} from '../accounts/api';
import {FinxplorMonitor} from './finxplor-monitor';

type Money = {currency:string;amountMinor:string};
type Decision = 'REVIEWED'|'DECLINED';
type Draft = {id:string;source:Money;receive:Money;institution:string;branch:string;deliveryMethod:string;
  exchangeRate:string;observedAt:string;senderFixture:string|null;recipientFixture:string|null;review:Decision|null};
const path='finxplor/drafts';
function money(value:Money){
  const digits=value.amountMinor.padStart(3,'0');
  return value.currency+' '+digits.slice(0,-2)+'.'+digits.slice(-2);
}
export function FinxplorDrafts(){
  const [drafts,setDrafts]=useState<Draft[]>([]),[busy,setBusy]=useState(true),[error,setError]=useState('');
  const [version,refresh]=useState(0);
  useEffect(()=>{
    let current=true;
    setBusy(true);setError('');
    adminRequest<{drafts:Draft[]}>(path).then(data=>{if(current)setDrafts(data.drafts);})
      .catch(()=>{if(current)setError('Could not load sandbox drafts.');})
      .finally(()=>{if(current)setBusy(false);});
    return ()=>{current=false;};
  },[version]);
  async function decide(id:string,decision:Decision){
    setBusy(true);setError('');
    try{
      const draft=await adminRequest<Draft>(path+'/'+id+'/review',{decision});
      setDrafts(rows=>rows.map(row=>row.id===id?draft:row));
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <><FinxplorMonitor/><section aria-label="Finxplor sandbox transfer drafts"><h2>Sandbox transfer drafts</h2>
    <button type="button" className="quiet" disabled={busy} onClick={()=>refresh(v=>v+1)}>Refresh drafts</button>
    {error&&<p role="alert">{error}</p>}
    {!busy&&!error&&!drafts.length&&<p>No Finxplor drafts yet.</p>}
    {drafts.map(row=><details key={row.id}><summary>{money(row.source)} → {money(row.receive)} · {row.deliveryMethod} · {row.review?.toLowerCase()??'awaiting review'}</summary>
      <dl><dt>Npay reference</dt><dd>{row.id}</dd><dt>Institution</dt><dd>{[row.institution,row.branch].filter(Boolean).join(' · ')}</dd>
        <dt>Exchange rate</dt><dd>1 USD = {row.exchangeRate} {row.receive.currency}</dd>
        <dt>Quoted</dt><dd>{new Date(row.observedAt).toLocaleString()}</dd>
        {row.senderFixture&&<><dt>Sandbox sender</dt><dd>{row.senderFixture}</dd><dt>Sandbox recipient</dt><dd>{row.recipientFixture}</dd></>}
      </dl><p>Indicative pricing. Finxplor has not supplied the fee or total debit.</p>
      {!row.review&&<><button disabled={busy} onClick={()=>decide(row.id,'REVIEWED')}>Mark reviewed</button>{' '}
        <button disabled={busy} onClick={()=>decide(row.id,'DECLINED')}>Decline draft</button></>}
    </details>)}
  </section></>;
}
