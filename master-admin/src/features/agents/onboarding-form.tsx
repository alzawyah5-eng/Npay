import {FormEvent,useEffect,useRef,useState} from 'react';
import {Account,adminRequest} from '../accounts/api';

const steps=['Personal information','Business information','Document uploads','Mobile sign-in'];
const documentFields={idFront:'Emirates ID front',idBack:'Emirates ID back',tradeLicense:'Trade license',agreement:'Signed agent agreement'};

function fileContent(file:File):Promise<string>{
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(',')[1]);
    reader.onerror=()=>reject(new Error('Could not read the selected document.'));
    reader.readAsDataURL(file);
  });
}

type Props={onCreated:(agent:Account)=>void; onDismiss:()=>void};
export function OnboardingForm({onCreated,onDismiss}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const stepTitle=useRef<HTMLHeadingElement>(null);
  const [step,setStep]=useState(0),[busy,setBusy]=useState(false);
  const [email,setEmail]=useState(''),[error,setError]=useState('');
  const saving=useRef(false);
  const last=step===steps.length-1;

  useEffect(()=>{
    const element=dialog.current!;
    element.showModal();
    return ()=>element.close();
  },[]);
  useEffect(()=>{stepTitle.current?.focus();},[step]);

  async function advance(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(saving.current)return;
    const form=event.currentTarget;
    setError('');
    for(const input of form.querySelectorAll<HTMLInputElement>('fieldset:not([hidden]) input')){
      const value=input.value.trim();
      input.setCustomValidity('');
      if(input.name==='emiratesId' && value && !/^784\d{12}$/.test(value.replace(/[- ]/g,''))){
        input.setCustomValidity('Enter a 15-digit Emirates ID starting with 784.');
      }
      if(input.name==='mobile' && value && (!/^\+?[0-9 ()-]+$/.test(value)||!/^\d{7,15}$/.test(value.replace(/\D/g,'')))){
        input.setCustomValidity('Enter a valid mobile number.');
      }
      if(!input.reportValidity())return;
      if(input.type==='file'){
        const file=input.files?.[0];
        if(!file||!file.size||file.size>2*1024*1024){
          setError('Choose a non-empty file of up to 2 MiB for '+documentFields[input.name as keyof typeof documentFields]+'.');
          input.focus();return;
        }
      }
    }
    if(!last){setStep(step+1);return;}
    const fields=new FormData(form);
    saving.current=true;setBusy(true);
    try{
      const documents:Record<string,string>={};
      for(const key of Object.keys(documentFields)){
        documents[key]=await fileContent(fields.get(key) as File);
        fields.delete(key);
      }
      const {agent}=await adminRequest<{agent:Account}>('agent',{...Object.fromEntries(fields),documents});
      onCreated(agent);
    }catch(e){setError((e as Error).message);}
    finally{saving.current=false;setBusy(false);}
  }

  return <dialog ref={dialog} aria-labelledby="add-agent-title" className="agent-dialog"
    onCancel={event=>{event.preventDefault();if(!saving.current)onDismiss();}}>
    <div className="dialog-heading"><h2 id="add-agent-title">Add agent</h2>
      <button type="button" className="secondary" disabled={busy} onClick={onDismiss}>Cancel</button></div>
    <p className="hint">Step {step+1} of {steps.length}</p>
    <h3 ref={stepTitle} tabIndex={-1}>{steps[step]}</h3>
    <form noValidate onSubmit={advance} autoComplete="off">
      <fieldset hidden={step!==0} aria-label={steps[0]}>
        <label>Full name<input name="name" required maxLength={100}/></label>
        <label>Email address<input name="email" type="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/></label>
        <label>Mobile number<input name="mobile" type="tel" required maxLength={32}/></label>
        <label>Nationality<input name="nationality" required maxLength={100}/></label>
        <label>Emirates ID number<input name="emiratesId" required maxLength={24} placeholder="784-0000-0000000-0"/></label>
        <label>Emirates ID expiry date<input name="idExpiry" type="date" required/></label>
        <label>Address<input name="address" required maxLength={500}/></label>
      </fieldset>
      <fieldset hidden={step!==1} aria-label={steps[1]}>
        <label>Company / shop name<input name="company" required maxLength={200}/></label>
        <label>Trade license number<input name="licenseNumber" required maxLength={100}/></label>
        <label>Trade license expiry date<input name="licenseExpiry" type="date" required/></label>
        <label>Business address<input name="businessAddress" required maxLength={500}/></label>
      </fieldset>
      <fieldset hidden={step!==2} aria-label={steps[2]}>
        <p className="hint">PDF, JPEG or PNG. Up to 2 MiB per file.</p>
        {Object.entries(documentFields).map(([key,label])=><label key={key}>{label}<input type="file" name={key} accept=".pdf,.jpg,.jpeg,.png" required/></label>)}
      </fieldset>
      <fieldset hidden={!last} aria-label={steps[3]}>
        <p className="hint">The agent will sign in to the mobile app with <strong>{email}</strong> and this password.</p>
        <label>Agent password<input name="password" type="password" minLength={8} maxLength={128} required readOnly={busy} autoComplete="new-password"/></label>
      </fieldset>
      {error&&<p role="alert" className="error">{error}</p>}
      <div className="step-actions">
        {step>0&&<button type="button" className="secondary" disabled={busy} onClick={()=>{setError('');setStep(step-1);}}>Back</button>}
        <button type="submit" className="primary" disabled={busy}>{busy?'Adding agent…':last?'Add agent':'Continue'}</button>
      </div>
    </form>
  </dialog>;
}
