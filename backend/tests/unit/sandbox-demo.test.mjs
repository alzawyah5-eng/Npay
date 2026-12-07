import test from 'node:test';
import assert from 'node:assert/strict';
import {demoSession} from '../../scripts/local/sandbox-demo.mjs';

test('local demo completes both corridors, retries once, and reconciles exact balances',()=>{
  const demo=demoSession();
  for(const route of ['BDT_BKASH','PHP_GCASH']){
    const {quote,...rest}=demo.quote({route,amountMinor:'10000'});
    const input={quoteId:quote.id,...rest,requestId:'sandbox-'+route};
    const first=demo.submit(input),retry=demo.submit(input);
    assert.deepEqual(first.receipt,retry.receipt);
    assert.equal(first.receipt.synthetic,true);
    assert.equal(first.receipt.status,'COMPLETED');
    assert.equal(first.receipt.receive,route==='BDT_BKASH'?'300000':'150000');
  }
  assert.equal(demo.view().wallet.available,'79000');
  assert.equal(demo.view().wallet.reserved,'0');
  assert.equal(demo.view().transfers.length,2);
  assert.equal(demo.view().reconciliation,'MATCHED');
  assert.equal(demoSession().view().wallet.available,'100000');
});

test('local demo rejects tampered quotes, unsupported routes and overspending',()=>{
  const demo=demoSession();
  assert.throws(()=>demo.quote({route:'LIVE',amountMinor:'10000'}));
  for(const amountMinor of ['0','-1','1.1','01','10000000'])assert.throws(()=>demo.quote({route:'PHP_GCASH',amountMinor}));
  const {quote,...rest}=demo.quote({route:'PHP_GCASH',amountMinor:'100000'});
  assert.throws(()=>demo.submit({quoteId:quote.id,...rest,acceptedQuoteHash:'tampered',requestId:'tampered-quote'}));
  assert.throws(()=>demo.submit({quoteId:quote.id,...rest,requestId:'overdraft-attempt'}));
  assert.equal(demo.view().wallet.available,'100000');
  assert.equal(demo.view().wallet.reserved,'0');
});
