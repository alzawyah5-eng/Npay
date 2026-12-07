import {randomUUID} from 'node:crypto';
import {PhotonPayError, reference, requireValue} from './protocol.mjs';

const pageSize = 20;
const pageLimit = 500;
const purposes = ['supplier', 'logistics_freight', 'advertising_expense', 'vat_self', 'service_commission/salary',
  'service_charge', 'other_payout', 'kuajingbao-1688', 'drawback', 'withdraw'];
const orderStatuses = ['Processing', 'Success', 'Fail', 'Improved', 'Reversal', 'Refund', 'Unclaimed', 'Cancel'];
const fields = ['clearingNetworkName', 'fundingCurrency', 'feeBorneType', 'usePobo', 'paymentPurpose'];
const currencyCode = value => typeof value === 'string' && /^[A-Z]{3}$/.test(value);

// Only the two documented paginated reads below supply this function. Raw rows never enter the report.
async function scanPages(read, memberId, identity, visit) {
  const seen = new Set();
  let total;
  for (let index = 1; ; index++) {
    const page = await read({memberId, pageIndex: String(index), pageSize: String(pageSize)});
    requireValue(typeof page.total === 'string' && /^(0|[1-9]\d{0,8})$/.test(page.total) &&
      Array.isArray(page.data), 'INVALID_DISCOVERY_PAGE');
    total ??= Number(page.total);
    requireValue(total <= pageSize * pageLimit, 'DISCOVERY_LIMIT');
    requireValue(total === Number(page.total) && (page.pageIndex == null || page.pageIndex === String(index)) &&
      page.data.length === Math.min(pageSize, total - seen.size), 'INCONSISTENT_DISCOVERY_PAGE');
    for (const row of page.data) {
      requireValue(row?.memberId === memberId, 'MEMBER_MISMATCH');
      const id = identity(row);
      requireValue(typeof id === 'string' && id.length > 0 && !seen.has(id), 'INCONSISTENT_DISCOVERY_PAGE');
      seen.add(id);
      visit(row);
    }
    if (seen.size === total) return total;
  }
}

export async function merchantAccountCurrencies(get, memberId) {
  const currencies = new Set();
  await scanPages(params => get('account/list', {...params, ownerType: 'member'}), memberId,
    row => row.accountNo, row => {
      requireValue(row.ownerType === 'member' && (!row.ownerNo || row.ownerNo === memberId), 'ACCOUNT_OWNER_MISMATCH');
      requireValue(currencyCode(row.currency), 'INVALID_ACCOUNT_CURRENCY');
      currencies.add(row.currency);
    });
  return {currencies: [...currencies].sort()};
}

function historicalOrder(row) {
  const network = row.clearingNetworkName;
  const hasFee = currencyCode(row.feeCurrency) && typeof row.feeAmount === 'string' &&
    /^(0|[1-9]\d{0,17})(\.\d{1,18})?$/.test(row.feeAmount);
  return {
    status: orderStatuses.includes(row.status) ? row.status : null,
    clearingNetworkName: typeof network === 'string' && /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,63}$/.test(network) ? network : null,
    fundingCurrency: currencyCode(row.payoutCurrency) ? row.payoutCurrency : null,
    feeBorneType: ['OUR', 'SHARE'].includes(row.feeBorneType) ? row.feeBorneType : null,
    usePobo: ['Y', 'N'].includes(row.usePobo) ? row.usePobo : null,
    paymentPurpose: purposes.includes(row.paymentPurpose) ? row.paymentPurpose : null,
    historicalFee: hasFee ? {currency: row.feeCurrency, amountMajor: row.feeAmount} : null
  };
}

async function payoutHistory(get, memberId, gcashContacts) {
  const orders = [];
  let unattributedPhpOrders = 0;
  const totalMerchantOrders = await scanPages(params => get('payout/order/list', {...params, requestNo: randomUUID()}),
    memberId, row => reference(row.payoutOrderNo), row => {
      if (row.receivedCurrency !== 'PHP') return;
      const contact = row.contactInfo;
      if (!gcashContacts.has(contact?.contactId) || (contact.bankLocation && contact.bankLocation !== 'PH')) {
        unattributedPhpOrders++;
        return;
      }
      orders.push(historicalOrder(row));
    });
  const successful = orders.filter(order => order.status === 'Success');
  return {totalMerchantOrders, matchingOrders: orders.length, unattributedPhpOrders, orders,
    valuesOnSuccessfulOrders: Object.fromEntries(fields.map(field =>
      [field, [...new Set(successful.map(row => row[field]).filter(value => value !== null))].sort()]))};
}

async function observe(operation) {
  try {
    return {status: 'observed', ...await operation()};
  } catch (error) {
    if (!(error instanceof PhotonPayError) || ['MEMBER_MISMATCH', 'ACCOUNT_OWNER_MISMATCH'].includes(error.code)) throw error;
    return {status: 'unavailable', error: error.code, httpStatus: error.httpStatus, providerCode: error.providerCode,
      reason: error.reason};
  }
}

export async function discoverGcash({get, memberId, contactIds, indicativeRate}) {
  const merchantAccounts = await observe(() => merchantAccountCurrencies(get, memberId));
  const history = await observe(() => payoutHistory(get, memberId, contactIds));
  const usdPhpIndicativeRate = await observe(indicativeRate);
  return {merchantAccounts, payoutHistory: history, usdPhpIndicativeRate,
    payoutFeeInquiry: {status: 'no_documented_wallet_fee_quote', historicalFeesSource: 'payoutHistory.orders[].historicalFee'},
    merchantRouteApproval: 'not_established_by_discovery'};
}
