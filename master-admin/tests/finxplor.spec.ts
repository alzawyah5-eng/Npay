import {expect} from '@playwright/test';
import {test} from './admin-server';

test('administrator reviews an indicative Finxplor draft and independently reserves a qualified transfer',async({page,adminOrigin})=>{
  const draft={id:'test-reference',source:{currency:'USD',amountMinor:'100'},receive:{currency:'INR',amountMinor:'8362'},
    institution:'Test institution',branch:'',deliveryMethod:'UPI',exchangeRate:'83.6242',observedAt:'2026-12-07T10:00:00Z',review:null};
  let reviewed=false;
  let approved=false;
  const trial={state:'AWAITING_CHECKER',termsDigest:'synthetic-digest',currency:'INR',feeMinor:'10',debitMinor:'110',
    maxDebitMinor:'115',receiveMinor:'8362',rate:'83.62',expiresAt:'2031-01-01T00:00:00Z',actual:null};
  await page.route('**/v1/admin/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith('/me'))return route.fulfill({json:{id:'admin',name:'Test admin',email:'admin@example.invalid',role:'admin'}});
    if(path.endsWith('/agents'))return route.fulfill({json:{agents:[]}});
    if(path.endsWith('/wallet-transfer-drafts'))return route.fulfill({json:{items:[{
      id:'test-wallet-draft',agent:'Test agent',route:'PHP_GCASH',amountMinor:'1500',createdAt:draft.observedAt,
    }]}});
    if(path.endsWith('/alerts'))return route.fulfill({json:{alerts:[]}});
    if(path.endsWith('/drafts/monitoring')){
      const zero={currency:'USD',amountMinor:'0'};
      return route.fulfill({json:{environment:'sandbox',executionEnabled:false,audit:[],
        transfers:[{reference:'TEST-PRIOR-PAGE',last_reported_status:'Processing',last_seen:draft.observedAt,contradictory:true}],jobs:[
        {kind:'history',subject:'',code:'UNVERIFIED_LIST_ITEMS',outcome:'ALERT',last_success:draft.observedAt,
         details:{page:2,total:51,lastPage:true,references:[]}},
        {kind:'wallet',subject:'',code:'LOW_AVAILABLE_BALANCE',outcome:'ALERT',last_success:draft.observedAt,
         details:{balance:zero,available:{...zero,amountMinor:'-1'},status:'active',holdCount:0,limits:{daily:zero,monthly:zero,perTransaction:null},current:{minute:'1',hour:'2',day:'3'}}},
        {kind:'rate',subject:'USD/INR',code:'RATE_EXPIRED',outcome:'ALERT',last_success:draft.observedAt,details:null}
      ]}});
    }
    if(path.endsWith('/drafts'))return route.fulfill({json:{drafts:[{...draft,review:reviewed?'REVIEWED':null},
      {...draft,id:'simulated-upi',source:{currency:'AED',amountMinor:'100'},customerId:'customer',review:'REVIEWED',agentPrice:{rate:'90',receive:{currency:'INR',amountMinor:'9000'}},
        simulation:{stage:'SIMULATION_COMPLETE',expiresAt:draft.observedAt,consentAt:draft.observedAt,evidenceAt:draft.observedAt,
          confirmedAt:draft.observedAt,fee:{currency:'AED',amountMinor:'500'},total:{currency:'AED',amountMinor:'600'}}}]}});
    if(path.endsWith('/test-reference/trial')){
      if(route.request().method()==='POST'){
        expect(route.request().postDataJSON()).toEqual({decision:'APPROVE',termsDigest:trial.termsDigest});
        approved=true;return route.fulfill({json:{...trial,state:'QUEUED'}});
      }
      return route.fulfill({json:{trial}});
    }
    if(path.endsWith('/test-reference/review')){
      expect(route.request().postDataJSON()).toEqual({decision:'REVIEWED'});
      reviewed=true;return route.fulfill({json:{...draft,review:'REVIEWED'}});
    }
    return route.abort();
  });
  await page.goto(adminOrigin+'/#reconciliation');
  await expect(page.getByText('USD -0.01',{exact:true})).toBeVisible();
  await expect(page.getByText('External transfers disabled.')).toBeVisible();
  await expect(page.getByRole('cell',{name:'RATE_EXPIRED'})).toBeVisible();
  await page.getByText('Provider transfer history (51)').click();
  await expect(page.getByText('TEST-PRIOR-PAGE',{exact:false})).toBeVisible();
  await expect(page.getByText('Conflicting provider statuses require review',{exact:false})).toBeVisible();
  await page.getByRole('link',{name:'Transfers',exact:true}).click();
  const walletDraft=page.getByRole('row').filter({hasText:'test-wallet-draft'});
  await expect(walletDraft).toContainText('GCash');
  await expect(walletDraft).toContainText('15.00');
  const entry=page.locator('summary',{hasText:'INR 83.62'});
  await entry.click();
  await expect(page.getByText('1 USD = 83.6242 INR')).toBeVisible();
  await page.getByRole('button',{name:'Mark reviewed'}).click();
  await expect(entry).toContainText('reviewed');
  await page.getByRole('button',{name:'Check transfer status'}).click();
  await expect(page.getByText('AWAITING_CHECKER',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Approve and reserve'}).click();
  await expect(page.getByText('QUEUED',{exact:true})).toBeVisible();
  expect(approved).toBe(true);
  await page.getByRole('button',{name:'Refresh drafts'}).click();
  await expect(page.getByRole('button',{name:'Mark reviewed'})).toHaveCount(0);
  expect(reviewed).toBe(true);
  const simulation=page.locator('details').filter({has:page.locator('summary',{hasText:'Simulation complete'})});
  await simulation.locator('summary').click();
  await expect(simulation).toContainText('INR 90.00');
  await expect(simulation).toContainText('1 AED = 90 INR');
  await expect(simulation).toContainText('AED 5.00 / AED 6.00');
  await expect(simulation).toContainText('Simulated payment evidence');
  await expect(simulation).toContainText('Simulation confirmed');
});
