import {expect} from '@playwright/test';
import {test} from './admin-server';
import {loadEnvFile} from 'node:process';
import path from 'node:path';



test('seeded admin sees the agent dashboard and can sign out',async({page,loginOrigin})=>{
  await page.goto(loginOrigin,{waitUntil:'domcontentloaded'});
  loadEnvFile(path.resolve('../backend/.env'));
  await page.getByLabel('Email',{exact:true}).fill(process.env.NPAY_ADMIN_EMAIL!);
  await page.getByLabel('Password',{exact:true}).fill(process.env.NPAY_ADMIN_PASSWORD!);
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const directory=page.waitForResponse(r=>new URL(r.url()).pathname==='/v1/admin/agents');
  await page.reload({waitUntil:'domcontentloaded'});
  expect((await directory).status()).toBe(200);
  await page.getByRole('link',{name:'Agents',exact:true}).click();
  await page.getByRole('button',{name:'Add agent',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Add agent'})).toBeVisible();
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.getByRole('button',{name:'Sign out'}).click();
  await expect(page.getByRole('heading',{name:'Admin sign in'})).toBeVisible();
});

test('invalid credentials stay on the sign-in page',async({page,loginOrigin})=>{
  await page.goto(loginOrigin,{waitUntil:'domcontentloaded'});
  await page.getByLabel('Email',{exact:true}).fill('missing@example.invalid');
  await page.getByLabel('Password',{exact:true}).fill('invalid');
  await page.getByRole('button',{name:'Sign in'}).click();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Invalid email or password.');
});

test('Add agent opens in a populated directory and preserves both agents after a reload',async({page,adminOrigin})=>{
  const admin={id:'admin',name:'Test Admin',email:'admin@example.invalid',role:'admin'};
  const existing={id:'existing',name:'Existing Agent',email:'existing@example.invalid',role:'agent'};
  let saved:{id:string;name:string;email:string;role:string}|null=null;
  let posts=0;
  const fixture = await page.context().newPage();
  await fixture.setContent('<p>Attachment preview test</p><p style="break-before:page">Second page</p>');
  const pdf = await fixture.pdf();
  const png = await fixture.screenshot({clip:{x:0,y:0,width:180,height:50}});
  await fixture.close();
  await page.route('**/v1/admin/agent-support',r=>r.fulfill({json:{items:[]}}));
  await page.route('**/v1/admin/agent-access/recovery',r=>r.fulfill({json:{items:[]}}));
  await page.route('**/v1/admin/finxplor/drafts/monitoring',r=>r.fulfill({json:{environment:'sandbox',executionEnabled:false,jobs:[],audit:[],transfers:[]}}));
  await page.route('**/v1/admin/me',route=>route.fulfill({json:admin}));
  await page.route('**/v1/admin/agents',route=>route.fulfill({json:{agents:saved?[saved,existing]:[existing]}}));
  await page.route('**/v1/admin/agent',async route=>{
    if(route.request().method()==='POST'){
      posts++;
      const body=route.request().postDataJSON();
      expect(body.company).toBe('TEST SHOP');
      expect(body.name).toBe('TEST AGENT');
      expect(body.email).toBe('agent@example.invalid');
      expect(body.licenseNumber).toBe('TEST');
      expect(body.password).toBe('test app password');
      expect(Object.keys(body.documents).sort()).toEqual(['agreement','idBack','idFront','tradeLicense']);
      expect(body.documents.idFront).toBe(png.toString('base64'));
      for(const key of ['idBack','tradeLicense','agreement'])expect(body.documents[key]).toBe(pdf.toString('base64'));
      saved={id:'agent',name:body.name,email:body.email,role:'agent'};
    }
    await route.fulfill({json:{agent:saved}});
  });
  await page.goto(adminOrigin+'/#agents',{waitUntil:'domcontentloaded'});
  await expect(page.getByText(existing.email,{exact:true})).toBeVisible();
  const add=page.getByRole('button',{name:'Add agent',exact:true});
  await add.click();
  const dialog=page.getByRole('dialog',{name:'Add agent'});
  await dialog.getByLabel('Full name').fill('Discarded draft');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await add.click();
  await expect(dialog.getByLabel('Full name')).toHaveValue('');
  const next=dialog.getByRole('button',{name:'Continue'});
  await next.click();
  await expect(dialog.getByText('Step 1 of 4')).toBeVisible();
  const fields={
    'Full name':'Test Agent','Email address':'Agent@Example.INVALID','Mobile number':'+971500000001',
    'Nationality':'Test','Emirates ID number':'784200000000001','Address':'Test address',
  };
  for(const [label,value] of Object.entries(fields))await dialog.getByLabel(label,{exact:true}).fill(value);
  const other = await page.context().newPage();
  await other.bringToFront();
  await page.bringToFront();
  await expect(dialog.getByLabel('Address',{exact:true})).toHaveValue('TEST ADDRESS');
  await other.close();
  async function pickDate(label:string) {
    await dialog.getByRole('button',{name:label}).click();
    await page.getByRole('dialog',{name:label}).getByRole('button',{name:'Done'}).click();
  }
  await pickDate('Emirates ID expiry date');
  await next.click();
  await dialog.getByLabel('Company / shop name').fill('Temporary company');
  // A draft written by the previous release must also be removed on refresh.
  await page.evaluate(() => sessionStorage.setItem('npay.agent-onboarding.v1', JSON.stringify({owner:'admin',step:1})));
  await page.reload();
  await expect(add).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('npay.agent-onboarding.v1'))).toBeNull();
  await add.click();
  await expect(dialog.getByText('Step 1 of 4')).toBeVisible();
  for(const label of Object.keys(fields)) await expect(dialog.getByLabel(label,{exact:true})).toHaveValue('');
  await expect(dialog.locator('input[name=idExpiry]')).toHaveValue('');
  await expect(dialog.locator('input[name=company]')).toHaveValue('');
  for(const [label,value] of Object.entries(fields))await dialog.getByLabel(label,{exact:true}).fill(value);
  await pickDate('Emirates ID expiry date');
  await next.click();
  await dialog.getByRole('button',{name:'Back'}).click();
  await expect(dialog.getByLabel('Full name')).toHaveValue('TEST AGENT');
  await expect(dialog.getByLabel('Email address')).toHaveValue('agent@example.invalid');
  await expect(dialog.getByRole('button',{name:'Emirates ID expiry date'})).not.toHaveText('Choose date');
  await next.click();
  for(const [label,value] of Object.entries({'Company / shop name':'Test shop','Trade license number':'teSt','Business address':'Shop address'}))
    await dialog.getByLabel(label,{exact:true}).fill(value);
  await pickDate('Trade license expiry date');
  await next.click();
  await dialog.getByRole('button',{name:'Agreement',exact:true}).click();
  await next.click();
  await expect(dialog.getByRole('button',{name:'ID front',exact:true})).toHaveAttribute('aria-pressed','true');
  const front = dialog.locator('input[name=idFront]');
  await front.setInputFiles({name:'invalid.txt',mimeType:'text/plain',buffer:Buffer.from('test')});
  await expect(dialog.getByRole('alert')).toContainText('PDF, JPEG or PNG');
  await front.setInputFiles({name:'front.png',mimeType:'image/png',buffer:png});
  await expect(dialog.getByRole('img',{name:'Emirates ID front'})).toBeVisible();
  await expect.poll(()=>dialog.locator('.attachment-preview img').evaluate(el=>(el as HTMLImageElement).naturalWidth)).toBe(180);
  await dialog.getByRole('button',{name:'Next document'}).click();
  await dialog.locator('input[name=idBack]').setInputFiles({name:'back.pdf',mimeType:'application/pdf',buffer:pdf});
  await expect(dialog.locator('.attachment-preview canvas')).toBeVisible();
  await dialog.getByRole('button',{name:'Next',exact:true}).click();
  await expect(dialog.getByText('Page 2 of 2')).toBeVisible();
  await dialog.getByRole('button',{name:'Previous document'}).click();
  await expect(dialog.getByText('front.png')).toBeVisible();
  const chooser=page.waitForEvent('filechooser');
  await dialog.getByRole('button',{name:'Replace',exact:true}).click();
  await (await chooser).setFiles({name:'updated.png',mimeType:'image/png',buffer:png});
  await expect(dialog.getByText('updated.png')).toBeVisible();
  for(const [key,tab] of [['tradeLicense','License'],['agreement','Agreement']]){
    await dialog.getByRole('button',{name:tab,exact:true}).click();
    await dialog.locator('input[name='+key+']').setInputFiles({name:'test.pdf',mimeType:'application/pdf',buffer:pdf});
  }
  await expect(dialog.getByText('4 of 4 attached')).toBeVisible();
  await page.setViewportSize({width:375,height:740});
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await next.click();
  await dialog.getByRole('button',{name:'Back'}).click();
  await next.click();
  await expect(dialog.getByText('agent@example.invalid',{exact:true})).toBeVisible();
  await dialog.getByLabel('Agent password').fill('test app password');
  const confirmation=dialog.getByRole('checkbox',{name:'I confirm that all details and attachments are synthetic.'});
  if(process.env.NEXT_PUBLIC_NPAY_STAGING==='true'){
    await expect(confirmation).toHaveCSS('width','18px');
    await expect(confirmation).toHaveCSS('height','18px');
    await dialog.getByRole('button',{name:'Add agent',exact:true}).click();
    await expect(confirmation).toBeFocused();
    await confirmation.check();
  }else{
    await expect(confirmation).toHaveCount(0);
  }
  await dialog.getByRole('button',{name:'Add agent',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('TEST AGENT',{exact:true})).toBeVisible();
  await page.reload({waitUntil:'domcontentloaded'});
  await expect(page.getByText('agent@example.invalid',{exact:true})).toBeVisible();
  await expect(add).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button',{name:existing.name,exact:true}).click();
  await expect(page.getByRole('dialog')).toContainText(existing.email);
  expect(posts).toBe(1);
});

test('agent onboarding is available while provider monitoring is still loading', async ({page, adminOrigin}) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/v1/admin/me', route => route.fulfill({json:{id:'test-admin',name:'Test Admin',email:'admin@example.invalid',role:'admin'}}));
  await page.route('**/v1/admin/agents', route => route.fulfill({json:{agents:[]}}));
  await page.route('**/v1/admin/finxplor/drafts/monitoring', async route => {
    await gate;
    await route.fulfill({json:{environment:'sandbox',executionEnabled:false,jobs:[],transfers:[],audit:[]}});
  });
  try {
    await page.goto(adminOrigin,{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Add agent',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Add agent'})).toBeVisible();
  } finally { release(); }
});

test('a direct top-up visit and workspace refresh load only the visible register', async ({page, adminOrigin}) => {
  const paths: string[] = [];
  let reads = 0;
  await page.route('**/v1/admin/**', route => {
    const path = new URL(route.request().url()).pathname.replace('/v1/admin/', '');
    paths.push(path);
    if (path === 'me') return route.fulfill({json:{id:'admin',role:'admin',name:'Admin',email:'admin@example.invalid'}});
    if (path === 'workspace/topups') {
      reads++;
      return route.fulfill({json:{organization:'Test',nextCursor:null,items:[{
        id:'example-request',agent:'Test agent',amountMinor:'5000',createdAt:'2026-12-08T08:00:00Z',
        status:reads === 1 ? 'REQUESTED' : 'APPROVED',version:reads,availableActions:[]
      }]}});
    }
    return route.fulfill({status:404,json:{}});
  });
  await page.goto(adminOrigin + '/#topups', {waitUntil:'domcontentloaded'});
  const table = page.getByRole('region',{name:'Funding requests'});
  await expect(table.getByText('REQUESTED',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Refresh workspace',exact:true}).click();
  await expect(table.getByText('APPROVED',{exact:true})).toBeVisible();
  expect(paths).toEqual(['me','workspace/topups','workspace/topups']);
});
