import {expect,test} from '@playwright/test';
import {loadEnvFile} from 'node:process';
import path from 'node:path';

loadEnvFile(path.resolve('../backend/.env'));

test('seeded admin sees the agent dashboard and can sign out',async({page})=>{
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await page.getByLabel('Email',{exact:true}).fill(process.env.NPAY_ADMIN_EMAIL!);
  await page.getByLabel('Password',{exact:true}).fill(process.env.NPAY_ADMIN_PASSWORD!);
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Your agent'})).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Sign out'}).click();
  await expect(page.getByRole('heading',{name:'Admin sign in'})).toBeVisible();
});

test('invalid credentials stay on the sign-in page',async({page})=>{
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await page.getByLabel('Email',{exact:true}).fill('missing@example.invalid');
  await page.getByLabel('Password',{exact:true}).fill('invalid');
  await page.getByRole('button',{name:'Sign in'}).click();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Invalid email or password.');
});

test('Add agent preserves each step and shows the saved agent',async({page})=>{
  const admin={id:'admin',name:'Test Admin',email:'admin@example.invalid',role:'admin'};
  let saved:{id:string;name:string;email:string;role:string}|null=null;
  let posts=0;
  await page.route('**/v1/admin/me',route=>route.fulfill({json:admin}));
  await page.route('**/v1/admin/agent',async route=>{
    if(route.request().method()==='POST'){
      posts++;
      const body=route.request().postDataJSON();
      expect(body.company).toBe('Test shop');
      expect(body.password).toBe('test app password');
      expect(Object.keys(body.documents).sort()).toEqual(['agreement','idBack','idFront','tradeLicense']);
      expect(Object.values(body.documents).every(value=>value===Buffer.from('%PDF-test').toString('base64'))).toBeTruthy();
      saved={id:'agent',name:body.name,email:body.email,role:'agent'};
    }
    await route.fulfill({json:{agent:saved}});
  });
  await page.goto('/',{waitUntil:'domcontentloaded'});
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
    'Full name':'Test Agent','Email address':'agent@example.invalid','Mobile number':'+971500000001',
    'Nationality':'Test','Emirates ID number':'784200000000001','Emirates ID expiry date':'2030-01-01','Address':'Test address',
  };
  for(const [label,value] of Object.entries(fields))await dialog.getByLabel(label,{exact:true}).fill(value);
  await next.click();
  await dialog.getByRole('button',{name:'Back'}).click();
  await expect(dialog.getByLabel('Full name')).toHaveValue('Test Agent');
  await next.click();
  for(const [label,value] of Object.entries({'Company / shop name':'Test shop','Trade license number':'TEST','Trade license expiry date':'2030-01-01','Business address':'Shop address'}))
    await dialog.getByLabel(label,{exact:true}).fill(value);
  await next.click();
  for(const label of ['Emirates ID front','Emirates ID back','Trade license','Signed agent agreement'])
    await dialog.getByLabel(label,{exact:true}).setInputFiles({name:'test.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-test')});
  await next.click();
  await dialog.getByRole('button',{name:'Back'}).click();
  await next.click();
  await expect(dialog.getByText('agent@example.invalid',{exact:true})).toBeVisible();
  await dialog.getByLabel('Agent password').fill('test app password');
  await dialog.getByRole('button',{name:'Add agent',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Test Agent',{exact:true})).toBeVisible();
  await page.reload({waitUntil:'domcontentloaded'});
  await expect(page.getByText('agent@example.invalid',{exact:true})).toBeVisible();
  await expect(add).toHaveCount(0);
  expect(posts).toBe(1);
});
