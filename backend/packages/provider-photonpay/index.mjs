import { digest } from '../security/index.mjs';
export {PhotonPayClient} from './client.mjs';
export {providerSettings} from './settings.mjs';
export {verifyPayoutNotification} from './protocol.mjs';

// Historical in-memory provider used by the synthetic domain.
export class MockPhotonPay {
  constructor(state) { this.state=state; }
  getCapabilities() { return {synthetic:true,routes:['BDT_BKASH','PHP_GCASH'],live:false}; }
  submitPayout(reference,amount,scenario='success') {
    const existing = this.state.orders[reference];
    if (existing) { if(existing.amount!==amount) throw new Error('Provider reference payload mismatch'); return existing; }
    const status = scenario==='no-debit'?'DEFINITELY_FAILED':scenario==='unknown'?'OUTCOME_UNKNOWN':'COMPLETED';
    const order = {reference,amount,status,debit:status==='COMPLETED'?amount:'0',evidence:digest(`mock:${reference}:${status}`)};
    this.state.orders[reference]=order; return order;
  }
  queryPayout(reference) { return this.state.orders[reference] || {reference,status:'OUTCOME_UNKNOWN'}; }
  listStatementEntries() { return Object.values(this.state.orders); }
  getBalanceSnapshot() { const debit=Object.values(this.state.orders).reduce((sum,o)=>sum+BigInt(o.debit),0n); return {currency:'AED',minor:(BigInt(this.state.opening)-debit).toString(),asOf:this.state.asOf,source:'MOCK_PHOTONPAY',synthetic:true}; }
}
