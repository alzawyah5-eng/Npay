import { HttpException } from '@nestjs/common';
import { createDecipheriv, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { digest } from '../../../database/accounts.mjs';
import { document, seal } from '../../../database/onboarding.mjs';

const sha = (bytes: Buffer) => digest(bytes).toString('hex');
const context = (account: string, id: string) => 'npay/top-up/receipt/v1/' + account + '/' + id;
const receiptColumns = 'request_id,mime_type,byte_length,sha256,key_id,ciphertext';
const openStates = ['pending','in_review','approved'];

function receipt(encoded: unknown, account: string, id: string, key: Buffer) {
  let file;
  try { file = document(encoded); }
  catch (e) { throw new HttpException((e as Error).message, 400); }
  const { bytes, mime } = file;
  const complete = mime === 'application/pdf' ? /%%EOF\s*$/.test(bytes.subarray(-1024).toString('latin1'))
    : mime === 'image/jpeg' ? bytes.subarray(-2).equals(Buffer.from('ffd9','hex'))
    : bytes.subarray(-12).equals(Buffer.from('0000000049454e44ae426082','hex'));
  if (!complete) throw new HttpException('The supporting document is incomplete. Choose another PDF, JPEG or PNG.',400);
  return { hash: sha(bytes), values: [mime,bytes.length,sha(bytes),sha(key),seal(key,bytes,context(account,id))] };
}

export async function createTopUp(pool: Pool, account: string, amount: string, requestKey: string, encoded: unknown, key: Buffer) {
  const id = randomUUID();
  const file = receipt(encoded,account,id,key);
  const result = await pool.query(
    `WITH created AS (
       INSERT INTO npay_app.top_up_requests(id,account_id,request_key,amount_minor) VALUES($1,$2,$3,$4)
       ON CONFLICT(account_id,request_key) DO NOTHING RETURNING id,status,currency,amount_minor::text AS "amountMinor"
     ), stored AS (
       INSERT INTO npay_app.top_up_receipts(${receiptColumns}) SELECT id,$5,$6,$7,$8,$9 FROM created RETURNING request_id
     ) SELECT c.* FROM created c JOIN stored s ON c.id=s.request_id`, [id,account,requestKey,amount,...file.values]);
  if (result.rowCount) return result.rows[0];
  // A concurrent INSERT may have committed after the INSERT statement's snapshot.
  const existing = await pool.query(`SELECT r.id,r.status,r.currency,r.amount_minor::text AS "amountMinor"
    FROM npay_app.top_up_requests r JOIN npay_app.top_up_receipts d ON d.request_id=r.id
    WHERE r.account_id=$1 AND r.request_key=$2 AND r.amount_minor=$3 AND d.sha256=$4`, [account,requestKey,amount,file.hash]);
  if (!existing.rowCount) throw new HttpException('This request key was already used with different details.',409);
  return existing.rows[0];
}

export async function attachTopUpReceipt(pool: Pool, account: string, id: string, encoded: unknown, key: Buffer) {
  const file = receipt(encoded,account,id,key);
  const added = await pool.query(`WITH owned AS (
      SELECT id FROM npay_app.top_up_requests WHERE id=$1 AND account_id=$2 AND status=ANY($3::text[]) FOR UPDATE
    ) INSERT INTO npay_app.top_up_receipts(${receiptColumns}) SELECT id,$4,$5,$6,$7,$8 FROM owned
      ON CONFLICT(request_id) DO NOTHING RETURNING request_id`, [id,account,openStates,...file.values]);
  if (!added.rowCount) {
    const prior = await pool.query(`SELECT d.sha256 FROM npay_app.top_up_requests r
      LEFT JOIN npay_app.top_up_receipts d ON d.request_id=r.id WHERE r.id=$1 AND r.account_id=$2`,[id,account]);
    if (!prior.rowCount) throw new HttpException('Top-up request unavailable.',404);
    if (prior.rows[0].sha256 !== file.hash) throw new HttpException('This request is closed or already has a different document.',409);
  }
  return { id, attached: true };
}

export async function missingTopUpReceipts(pool: Pool, account: string) {
  const result = await pool.query(`SELECT r.id,r.amount_minor::text AS "amountMinor",r.status,r.created_at AS "createdAt"
    FROM npay_app.top_up_requests r WHERE r.account_id=$1 AND r.status=ANY($2::text[])
    AND NOT EXISTS(SELECT FROM npay_app.top_up_receipts d WHERE d.request_id=r.id)
    ORDER BY r.created_at,r.id LIMIT 50`,[account,openStates]);
  return { items: result.rows };
}

export async function downloadTopUpReceipt(pool: Pool, admin: string, id: string, key: Buffer) {
  const {rows:[d]} = await pool.query(`SELECT r.account_id,d.mime_type,d.sha256,d.key_id,d.ciphertext
    FROM npay_app.top_up_requests r JOIN npay_app.top_up_receipts d ON d.request_id=r.id
    LEFT JOIN npay_app.agent_onboarding a ON a.account_id=r.account_id
    WHERE r.id=$1 AND (a.created_by=$2 OR npay_private.dashboard_wallet_link($2,r.account_id) IS NOT NULL)`,[id,admin]);
  if (!d) throw new HttpException('Supporting document unavailable.',404);
  const encrypted: Buffer = d.ciphertext;
  const decipher = createDecipheriv('aes-256-gcm',key,encrypted.subarray(0,12));
  decipher.setAuthTag(encrypted.subarray(12,28));
  decipher.setAAD(Buffer.from(context(d.account_id,id)));
  const bytes = Buffer.concat([decipher.update(encrypted.subarray(28)),decipher.final()]);
  if (d.key_id !== sha(key) || d.sha256 !== sha(bytes)) throw new HttpException('Document integrity check failed.',503);
  await pool.query("INSERT INTO npay_app.top_up_receipt_access(request_id,sha256,admin_id,action) VALUES($1,$2,$3,'download')",[id,d.sha256,admin]);
  return { bytes, mime: String(d.mime_type), hash: String(d.sha256) };
}
