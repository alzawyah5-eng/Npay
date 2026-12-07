import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
const browser=await chromium.launch({headless:true,timeout:15000});
try{
  const page=await browser.newPage();
  page.setDefaultTimeout(10000);
  await page.goto('http://127.0.0.1:4200');
  await page.waitForFunction(()=>document.getElementById('wallet').textContent.includes('Available AED'));
  const initial=Number((await page.locator('#wallet').textContent()).match(/Available AED ([0-9.]+)/)[1]);
  for(const route of ['BDT_BKASH','PHP_GCASH']){
    await page.locator('#route').selectOption(route);
    await page.getByRole('button',{name:'Get test quote'}).click();
    await page.locator('#review').waitFor({state:'visible'});
    await page.getByRole('checkbox').check();
    await page.getByRole('button',{name:'Confirm test transfer'}).click();
    await page.locator('#review').waitFor({state:'hidden'});
    assert.match(await page.locator('#receipt').textContent(),/COMPLETED/);
  }
  assert.ok((await page.locator('#wallet').textContent()).includes('Available AED '+(initial-210).toFixed(2)));
  assert.match(await page.locator('#reconciliation').textContent(),/MATCHED/);
  console.log('PASS browser: both simulated corridors, consent, receipts, exact AED 210 debit and matched reconciliation.');
}finally{await browser.close();}
