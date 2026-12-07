import {randomUUID} from 'node:crypto';
import {DEFAULT_MIN_VERSION} from 'node:tls';
import {PhotonPayError, currency, fromMajor, positiveId, readReply, reference, requireValue, signature, toMajor} from './protocol.mjs';
import {routes} from './settings.mjs';
import {discoverGcash, merchantAccountCurrencies} from './gcash-discovery.mjs';

const origins = {sandbox: 'https://x-api.sandbox.photontech.cc', production: 'https://x-api.photonpay.com'};
const wallet = '/wallet/openApi/v4/';
const productionReads = new Set([
  'POST /oauth2/token/accessToken', 'POST /member/openApi/v4/wallet/status/query',
  'GET ' + wallet + 'account/single', 'GET ' + wallet + 'account/list',
  'GET ' + wallet + 'payout/order/list', 'POST ' + wallet + 'recipient/front/end'
]);
const gcashDiscoveryReads = new Set(['GET ' + wallet + 'recipient/list', 'GET ' + wallet + 'exchange/rate']);
const statuses = ['Processing', 'Success', 'Fail', 'Improved', 'Reversal', 'Refund', 'Unclaimed', 'Cancel'];
const recipientStatuses = ['not activated', 'activating', 'failed', 'init', 'approved', 'rejected', 'modify', 'incompleted', 'required'];
const walletNames = {BDT_BKASH: 'bKash', PHP_GCASH: 'GCash'};
const contactFields = new Set(['bankName', 'contactName', 'digitalWalletAccountId', 'firstName', 'lastName',
  'recipientAddress', 'recipientLocation', 'recipientProvince', 'recipientCity', 'postCode', 'contact',
  'reservedPhoneNumber', 'email', 'dateOfBirth', 'identificationNo']);

function isPositiveRate(value) {
  return typeof value === 'string' && /^(0|[1-9]\d{0,15})(\.\d{1,18})?$/.test(value) && /[1-9]/.test(value);
}

function rate(value) {
  requireValue(isPositiveRate(value));
  return value;
}

function dateTime(value) {
  requireValue(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})?$/.test(value));
  return value;
}

export class PhotonPayClient {
  #config;
  #fetch;
  #clock;
  #session;
  #login;

  constructor(config, {fetchImpl = fetch, clock = Date.now} = {}) {
    requireValue(Object.hasOwn(origins, config.environment) && config.appId && config.appSecret, 'PHOTONPAY_CONFIG_REQUIRED');
    positiveId(config.memberId);
    this.#config = config;
    this.#fetch = fetchImpl;
    this.#clock = clock;
  }

  async #request(path, {method = 'GET', headers, body, params} = {}, allowedReads = productionReads) {
    if (this.#config.environment === 'production') {
      requireValue(allowedReads.has(method + ' ' + path), 'PRODUCTION_OPERATION_DISABLED');
      requireValue(process.env.NODE_TLS_REJECT_UNAUTHORIZED !== '0' && ['TLSv1.2','TLSv1.3'].includes(DEFAULT_MIN_VERSION),
        'TLS_VERIFICATION_REQUIRED');
    }
    const url = new URL(path, origins[this.#config.environment]);
    if (params) url.search = new URLSearchParams(params).toString();
    try {
      const response = await this.#fetch(url, {method, headers, body, redirect: 'error',
        cache: 'no-store', signal: AbortSignal.timeout(10000)});
      return await readReply(response);
    } catch (error) {
      if (error?.code === 'PROVIDER_TOKEN_REJECTED' && this.#session?.token === headers?.['X-PD-TOKEN']) this.#session = undefined;
      if (error instanceof PhotonPayError) throw error;
      throw new PhotonPayError('PROVIDER_UNAVAILABLE');
    }
  }

  async #authenticate() {
    const credentials = Buffer.from(this.#config.appId + '/' + this.#config.appSecret).toString('base64');
    const {data} = await this.#request('/oauth2/token/accessToken', {method: 'POST',
      headers: {Authorization: 'basic ' + credentials, 'Content-Type': 'application/json'}});
    requireValue(typeof data.token === 'string' && /^[\x21-\x7e]{1,8192}$/.test(data.token) &&
      /^\d{13}$/.test(data.expiresIn) && Number(data.expiresIn) > this.#clock(), 'TOKEN_RESPONSE_INVALID');
    this.#session = {token: data.token, expiresAt: Number(data.expiresIn)};
    return data.token;
  }

  async #token() {
    if (this.#session && this.#clock() + 30000 < this.#session.expiresAt) return this.#session.token;
    this.#login ??= this.#authenticate().finally(() => { this.#login = undefined; });
    return this.#login;
  }

  #member(data) {
    requireValue(data?.memberId === this.#config.memberId, 'MEMBER_MISMATCH');
    return data;
  }

  #route(name) {
    requireValue(Object.hasOwn(this.#config.routes, name), 'ROUTE_APPROVAL_REQUIRED');
    return this.#config.routes[name];
  }

  async #get(path, params, allowedReads) {
    return this.#request(wallet + path, {params, headers: {'X-PD-TOKEN': await this.#token()}}, allowedReads);
  }

  async #signedOptions(payload) {
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const sig = signature(body, this.#config.privateKey);
    return {method: 'POST', body, headers: {'Content-Type': 'application/json', 'X-PD-SIGN': sig,
      'X-PD-TOKEN': await this.#token()}};
  }

  async checkSandboxConnection() {
    requireValue(this.#config.environment === 'sandbox', 'SANDBOX_REQUIRED');
    const checks = {authentication: 'skipped', merchantAndUsdBalance: 'skipped', indicativeAedUsdRate: 'skipped'};
    let step = 'authentication';
    try {
      await this.#token();
      checks[step] = 'passed';
      step = 'merchantAndUsdBalance';
      await this.balance('USD');
      checks[step] = 'passed';
      step = 'indicativeAedUsdRate';
      await this.indicativeRate('AED', 'USD');
      checks[step] = 'passed';
      return {environment: 'sandbox', checks};
    } catch (error) {
      checks[step] = 'failed';
      if (!(error instanceof PhotonPayError)) return {environment: 'sandbox', checks, error: 'PROVIDER_UNAVAILABLE'};
      return {environment: 'sandbox', checks, error: error.code,
        ...(error.httpStatus && {httpStatus: error.httpStatus}), ...(error.providerCode && {providerCode: error.providerCode}),
        ...(error.reason && {reason: error.reason})};
    }
  }

  async balance(code) {
    const {data} = await this.#get('account/single', {currency: currency(code), accountType: 'FT10001'});
    this.#member(data);
    requireValue(data.accountType === 'FT10001' && data.currency === code);
    return {available: fromMajor(code, data.realTimeBalance, {signed: true}), providerTime: dateTime(data.returnedAt),
      observedAt: new Date(this.#clock()).toISOString()};
  }

  async productionWalletStatus() {
    requireValue(this.#config.environment === 'production', 'PRODUCTION_REQUIRED');
    const options = await this.#signedOptions({memberId: this.#config.memberId, productCode: 'PhotonWallet'});
    const {data} = await this.#request('/member/openApi/v4/wallet/status/query', options);
    this.#member(data);
    requireValue(data.productCode === 'PhotonWallet' &&
      ['ENABLED', 'PENDING', 'CLOSED', 'INELIGIBLE', 'NOT_SUBSCRIBED'].includes(data.productAccessStatus));
    return data.productAccessStatus;
  }

  async productionReadiness(routeName) {
    requireValue(this.#config.environment === 'production', 'PRODUCTION_REQUIRED');
    const result = {authentication:'skipped', merchantAndUsdBalance:'skipped', signedWalletStatus:'skipped',
      accountCurrencies:'skipped', routes:{}, productionDispatchAvailable:false};
    if (routeName !== undefined) {
      requireValue(Object.hasOwn(routes, routeName), 'UNKNOWN_ROUTE');
      const blockers = [];
      if (!Object.hasOwn(this.#config.routes, routeName)) blockers.push('ROUTE_APPROVAL_REQUIRED');
      if (!/^[a-f0-9]{64}$/.test(this.#config.termsDigest ?? '')) blockers.push('PRODUCTION_TERMS_REQUIRED');
      if (!this.#config.privateKey) blockers.push('MERCHANT_SIGNING_KEY_REQUIRED');
      result.routeConfiguration = {route:routeName, passed:blockers.length === 0, blockers};
      if (blockers.length) return result;
    }
    async function check(name, operation) {
      try { result[name] = {passed:true, value:await operation()}; return true; }
      catch (error) {
        result[name] = {passed:false, error:error instanceof PhotonPayError ? error.code : 'PROVIDER_UNAVAILABLE',
          httpStatus:error.httpStatus, providerCode:error.providerCode, reason:error.reason};
        return false;
      }
    }
    if (!await check('authentication', async () => {await this.#token(); return 'authenticated';})) return result;
    if (!await check('merchantAndUsdBalance', async () => (await this.balance('USD')).available)) return result;
    const walletStatusVerified = await check('signedWalletStatus', () => this.productionWalletStatus());
    if (!walletStatusVerified) return result;
    if (result.signedWalletStatus.value !== 'ENABLED') {
      result.signedWalletStatus = {
        passed: false, error: 'WALLET_PRODUCT_NOT_ENABLED', value: result.signedWalletStatus.value
      };
      return result;
    }
    await check('accountCurrencies', () => merchantAccountCurrencies((path,params) => this.#get(path,params), this.#config.memberId));
    if (routeName !== undefined && this.#config.routes[routeName].fundingCurrency !== 'USD') {
      const funding = this.#config.routes[routeName].fundingCurrency;
      if (!await check('fundingBalance', async () => (await this.balance(funding)).available)) return result;
    }
    for (const name of routeName === undefined ? Object.keys(routes) : [routeName]) {
      if (!Object.hasOwn(this.#config.routes, name)) result.routes[name] = 'ROUTE_APPROVAL_REQUIRED';
      else await check(name, async () => ({requirementsProfiles:(await this.beneficiaryRequirements(name)).length}));
    }
    return result;
  }

  async #walletRecipients(getPage) {
    const recipients = [];
    const seen = new Set();
    const pageSize = 20;
    let total;
    for (let pageIndex = 1; ; pageIndex++) {
      const page = await getPage({memberId: this.#config.memberId, requestNo: randomUUID(),
        paymentType: 'PTW', pageIndex: String(pageIndex), pageSize: String(pageSize)});
      requireValue(typeof page.total === 'string' && /^(0|[1-9]\d{0,8})$/.test(page.total) &&
        Array.isArray(page.data), 'INVALID_RECIPIENT_PAGE');
      total ??= Number(page.total);
      requireValue(total <= 10000, 'RECIPIENT_DISCOVERY_LIMIT');
      requireValue(total === Number(page.total) && (page.pageIndex == null || page.pageIndex === String(pageIndex)) &&
        page.data.length === Math.min(pageSize, total - recipients.length), 'INCONSISTENT_RECIPIENT_PAGE');
      for (const row of page.data) {
        this.#member(row);
        requireValue(row.paymentType === 'PTW', 'RECIPIENT_SCOPE_MISMATCH');
        const id = positiveId(row.contactId);
        requireValue(!seen.has(id), 'INCONSISTENT_RECIPIENT_PAGE');
        seen.add(id);
        const currencies = row.currency ? String(row.currency).split(',').map(value => value.trim()) : [];
        requireValue(currencies.every(value => /^[A-Z]{3}$/.test(value)), 'INVALID_RECIPIENT_CURRENCY');
        const country = row.bankLocation || null;
        const operator = row.digitalWalletOperator || null;
        requireValue(country === null || (typeof country === 'string' && /^[A-Z]{2}$/.test(country)), 'INVALID_RECIPIENT_COUNTRY');
        requireValue(operator === null || (typeof operator === 'string' && /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,63}$/.test(operator)),
          'INVALID_RECIPIENT_OPERATOR');
        recipients.push({contactId: id, country, currencies,
          digitalWalletOperator: operator, status: recipientStatuses.includes(row.status) ? row.status : 'unrecognized'});
      }
      if (recipients.length === total) break;
    }
    return recipients;
  }

  async discoverProductionGcash() {
    requireValue(this.#config.environment === 'production', 'PRODUCTION_REQUIRED');
    const walletStatus = await this.productionWalletStatus();
    requireValue(walletStatus === 'ENABLED', 'WALLET_PRODUCT_NOT_ENABLED');
    const balance = await this.balance('USD');
    const recipients = await this.#walletRecipients(params =>
      this.#get('recipient/list', {...params, status: 'approved'}, gcashDiscoveryReads));
    requireValue(recipients.every(row => row.status === 'approved'), 'RECIPIENT_SCOPE_MISMATCH');
    const approved = recipients.filter(row => row.country === 'PH' && row.currencies.includes('PHP') &&
      row.digitalWalletOperator === 'GCash').length;
    requireValue(approved > 0, 'NO_APPROVED_GCASH_RECIPIENT');
    const indicativeUsdPhp = await this.#rate('USD', 'PHP', gcashDiscoveryReads);
    return {environment: 'production', walletStatus, balance, approvedGcashRecipients: approved, indicativeUsdPhp};
  }

  async discoverSandboxWallets({showContactIds = false, gcash = false} = {}) {
    requireValue(this.#config.environment === 'sandbox', 'SANDBOX_REQUIRED');
    await this.balance('USD');
    const recipients = await this.#walletRecipients(params => this.#get('recipient/list', params));
    const observations = {};
    let gcashContactIds;
    for (const [name, route] of Object.entries(routes)) {
      const configuredOperator = this.#config.routes[name]?.digitalWalletOperator;
      const matching = recipients.filter(row => row.country === route.country && row.currencies.includes(route.receive) &&
        (row.digitalWalletOperator?.toLowerCase() === walletNames[name].toLowerCase() ||
          (configuredOperator && row.digitalWalletOperator === configuredOperator)));
      observations[name] = {wallet: walletNames[name], targetCountry: route.country, targetCurrency: route.receive,
        matchingContacts: matching.length, observedOperators: [...new Set(matching.map(row => row.digitalWalletOperator))],
        localProfileValidated: Boolean(this.#config.routes[name])};
      if (name === 'PHP_GCASH' && gcash) gcashContactIds = new Set(matching.map(row => row.contactId));
    }
    const report = {environment: 'sandbox', merchantVerified: true, paymentType: 'PTW', totalRecipients: recipients.length,
      recipients: recipients.map(row => ({...row, contactId: showContactIds === true ? row.contactId : '[redacted]'})), routes: observations};
    if (gcash) report.gcash = await discoverGcash({memberId: this.#config.memberId, contactIds: gcashContactIds,
      get: (path, params) => this.#get(path, params), indicativeRate: () => this.indicativeRate('USD', 'PHP')});
    return report;
  }

  async indicativeRate(sell, buy) {
    return this.#rate(sell, buy);
  }

  async #rate(sell, buy, allowedReads) {
    const pair = currency(sell) + '/' + currency(buy);
    requireValue(sell !== buy);
    const requestNo = randomUUID();
    const {data} = await this.#get('exchange/rate', {requestNo, currencyPair: pair}, allowedReads);
    this.#member(data);
    requireValue(data.requestNo === requestNo && data.currencyPair === pair);
    return {currencyPair: pair, rate: rate(data.rate), providerTime: dateTime(data.ratedAt)};
  }

  async exchangeQuote({sellCurrency, buyCurrency, buyMinor, sellMinor, deliveryDate}) {
    requireValue(this.#config.environment === 'sandbox', 'PRODUCTION_OPERATION_DISABLED');
    currency(sellCurrency);
    currency(buyCurrency);
    requireValue((buyMinor === undefined) !== (sellMinor === undefined));
    const side = sellMinor === undefined ? 'buy' : 'sell';
    requireValue(sellCurrency !== buyCurrency && typeof deliveryDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(deliveryDate) && Number.isFinite(Date.parse(deliveryDate)) &&
      new Date(deliveryDate).toISOString().slice(0, 10) === deliveryDate);
    const requestNo = randomUUID();
    const options = await this.#signedOptions({requestNo, memberId: this.#config.memberId, sellCurrency,
      buyCurrency, side, amount: toMajor(buyMinor ?? sellMinor), deliveryDate});
    const {data} = await this.#request(wallet + 'exchange/quote', options);
    this.#member(data);
    requireValue(data.requestNo === requestNo && data.sellCurrency === sellCurrency && data.buyCurrency === buyCurrency &&
      data.side === side && data.deliveryDate === deliveryDate && /^[1-9]\d{0,8}$/.test(data.rateTtl));
    const buy = fromMajor(buyCurrency, data.buyAmount);
    const sell = fromMajor(sellCurrency, data.sellAmount);
    requireValue(buy.amountMinor !== '0' && sell.amountMinor !== '0');
    requireValue(side === 'buy' ? buy.amountMinor === buyMinor : sell.amountMinor === sellMinor);
    return {requestNo, inquiryOrderNo: reference(data.inquiryOrderNo), sell, buy,
      rate: rate(data.rate), rateTtlSeconds: Number(data.rateTtl), providerTime: dateTime(data.ratedAt)};
  }

  async beneficiaryRequirements(name) {
    const route = this.#route(name);
    return this.#requirements(route);
  }

  async candidateRequirements(route) {
    requireValue(this.#config.environment === 'production', 'PRODUCTION_REQUIRED');
    requireValue((route?.country === 'BD' && route.receive === 'BDT' && route.digitalWalletOperator === 'bKash') ||
      (route?.country === 'PH' && route.receive === 'PHP' && route.digitalWalletOperator === 'GCash'), 'INVALID_ROUTE_CANDIDATE');
    return this.#requirements(route);
  }

  async #requirements(route) {
    const options = await this.#signedOptions({memberId: this.#config.memberId, accountType: 'individual',
      bankLocation: route.country, currency: route.receive, paymentType: 'PTW', digitalWalletOperator: route.digitalWalletOperator});
    const {data} = await this.#request(wallet + 'recipient/front/end', options);
    requireValue(Array.isArray(data) && data.length > 0);
    return data.map(item => {
      this.#member(item);
      requireValue(item.accountType === 'individual' && item.bankLocation === route.country &&
        (!item.currency || item.currency === route.receive) && Array.isArray(item.requiredFields) && item.requiredFields.length > 0);
      const materials = item.supplementaryMaterialKey ?? item.supplementaryMaterials ?? '';
      requireValue(typeof materials === 'string' && materials.length <= 2048);
      return {fields: item.requiredFields.map(field => {
        requireValue(typeof field?.name === 'string' && /^[a-zA-Z][a-zA-Z0-9_.]{0,95}$/.test(field.name) &&
          typeof field.validationRule === 'string' && field.validationRule.length <= 2048);
        return {name: field.name, validationRule: field.validationRule};
      }), supplementaryMaterials: materials || null};
    });
  }

  async lookupBeneficiary(name, registrationNo, contactId) {
    const route = this.#route(name);
    if (contactId !== undefined) positiveId(contactId);
    const params = {memberId: this.#config.memberId, requestNo: reference(registrationNo),
      accountType: 'individual', paymentType: 'PTW', pageIndex: '1', pageSize: '2'};
    const page = await this.#get('recipient/list', params);
    const unknown = {outcome: 'OUTCOME_UNKNOWN', registrationNo};
    if (page.total !== '1' || !Array.isArray(page.data) || page.data.length !== 1) return unknown;
    const row = this.#member(page.data[0]);
    const matchesReference = row.requestNo === undefined ? contactId !== undefined : row.requestNo === registrationNo;
    const matchesContact = contactId === undefined || row.contactId === contactId;
    const matchesWallet = row.paymentType === 'PTW' && row.accountType === 'individual' && row.bankLocation === route.country &&
      row.currency === route.receive && row.digitalWalletOperator === route.digitalWalletOperator;
    const knownStatus = recipientStatuses.includes(row.status);
    if (!matchesReference || !matchesContact || !matchesWallet || !knownStatus) return unknown;
    return {outcome: 'OBSERVED', registrationNo, contactId: positiveId(row.contactId), status: row.status};
  }

  async approvedContact(name, registrationNo, contactId) {
    const row = await this.lookupBeneficiary(name, registrationNo, positiveId(contactId));
    requireValue(row.outcome === 'OBSERVED' && row.status === 'approved', 'CONTACT_UNCONFIRMED');
    return {contactId, routeName: name};
  }

  async registerBeneficiary(name, registrationNo, details) {
    requireValue(this.#config.environment === 'sandbox', 'PRODUCTION_REGISTRATION_UNAVAILABLE');
    const route = this.#route(name);
    const payload = {memberId: this.#config.memberId, requestNo: reference(registrationNo), accountType: 'individual',
      paymentType: 'PTW', bankLocation: route.country, currency: route.receive, digitalWalletOperator: route.digitalWalletOperator};
    requireValue(details && typeof details === 'object' && !Array.isArray(details), 'CONTACT_FIELDS_REQUIRED');
    for (const [field, value] of Object.entries(details)) {
      requireValue(contactFields.has(field) && typeof value === 'string' && value.trim() && value.length <= 256, 'CONTACT_FIELDS_REQUIRED');
      payload[field] = value;
    }
    for (const field of ['bankName', 'contactName', 'digitalWalletAccountId']) requireValue(payload[field], 'CONTACT_FIELDS_REQUIRED');
    // Send identifying fields only after the credentials resolve to the configured main member.
    await this.balance(route.fundingCurrency);
    const rules = await this.beneficiaryRequirements(name);
    requireValue(rules.length === 1 && !rules[0].supplementaryMaterials?.length, 'CONTACT_REQUIREMENTS_NEED_REVIEW');
    for (const {name: field} of rules[0].fields) requireValue(Object.hasOwn(payload, field), 'CONTACT_FIELDS_REQUIRED');
    const options = await this.#signedOptions(payload);
    try {
      const {data} = await this.#request(wallet + 'recipient/insert', options);
      this.#member(data);
      requireValue(data.requestNo === registrationNo && data.accountType === 'individual' && data.paymentType === 'PTW' &&
        data.bankLocation === route.country && data.currency === route.receive && data.digitalWalletOperator === route.digitalWalletOperator &&
        data.digitalWalletAccountId === details.digitalWalletAccountId);
      return {outcome: 'REGISTERED', registrationNo, contactId: positiveId(data.contactId)};
    } catch {
      return {outcome: 'OUTCOME_UNKNOWN', registrationNo};
    }
  }

  // The caller must already own the durable claim and the reviewed contact/quote binding.
  async submitReservedPayout(instruction, beforeSubmit) {
    requireValue(this.#config.environment === 'sandbox', 'PRODUCTION_DISPATCH_UNAVAILABLE');
    const {routeName, requestNo, contactId, receiveMinor, fundingCurrency, approvalRef, expiresAt, maxFundingDebitMinor} = instruction;
    const route = this.#route(routeName);
    requireValue(instruction.memberId === this.#config.memberId && approvalRef === route.approvalRef &&
      fundingCurrency === route.fundingCurrency && instruction.receiveCurrency === route.receive, 'INSTRUCTION_MISMATCH');
    requireValue(typeof expiresAt === 'string' && expiresAt.endsWith('Z') && Date.parse(expiresAt) > this.#clock(), 'QUOTE_EXPIRED');
    const payload = {requestNo: reference(requestNo), memberId: this.#config.memberId,
      beneficiaryInfo: {contactId: JSON.rawJSON(positiveId(contactId))},
      tradeInfo: {clearingNetworkName: route.clearingNetworkName, usePobo: route.usePobo, paymentPurpose: route.paymentPurpose,
        feeBorneType: route.feeBorneType, payoutCurrency: fundingCurrency, receivedCurrency: route.receive, receivedAmount: toMajor(receiveMinor)}};
    // Verify the token's default merchant before using the signed payout operation.
    const debitLimit = BigInt(positiveId(maxFundingDebitMinor));
    const snapshot = await this.balance(fundingCurrency);
    requireValue(BigInt(snapshot.available.amountMinor) >= debitLimit, 'INSUFFICIENT_PROVIDER_FUNDS');
    await this.approvedContact(routeName, instruction.registrationNo, contactId);
    const options = await this.#signedOptions(payload);
    requireValue(Date.parse(expiresAt) > this.#clock(), 'QUOTE_EXPIRED');
    requireValue(typeof beforeSubmit === 'function' && await beforeSubmit(snapshot), 'SUBMISSION_NOT_ARMED');
    requireValue(Date.parse(expiresAt) > this.#clock(), 'QUOTE_EXPIRED');
    try {
      const {data} = await this.#request(wallet + 'payout', options);
      this.#member(data);
      requireValue(data.requestNo === requestNo && data.receivedCurrency === route.receive && data.payoutCurrency === fundingCurrency &&
        fromMajor(route.receive, data.receivedAmount).amountMinor === receiveMinor && statuses.includes(data.status) &&
        data.feeCurrency === fundingCurrency && data.contactInfo?.contactId === contactId &&
        data.clearingNetworkName === route.clearingNetworkName &&
        BigInt(fromMajor(fundingCurrency, data.payoutAmount).amountMinor) +
        BigInt(fromMajor(fundingCurrency, data.feeAmount).amountMinor) <= debitLimit);
      return {outcome: 'ACCEPTED', requestNo, payoutOrderNo: reference(data.payoutOrderNo)};
    } catch {
      return {outcome: 'OUTCOME_UNKNOWN', requestNo};
    }
  }

  async lookupPayout({requestNo, payoutOrderNo}, walletDigest = undefined) {
    const params = {memberId: this.#config.memberId, requestNo: randomUUID(), payoutRequestNo: reference(requestNo), pageIndex: '1', pageSize: '2'};
    if (payoutOrderNo !== undefined) params.payoutOrderNo = reference(payoutOrderNo);
    const reply = await this.#get('payout/order/list', params);
    requireValue(Array.isArray(reply.data));
    if (reply.total !== '1' || reply.data.length !== 1) return {outcome: 'OUTCOME_UNKNOWN', requestNo};
    const data = this.#member(reply.data[0]);
    const orderNo = reference(data.payoutOrderNo);
    // The documented list row omits requestNo. The merchant-scoped payoutRequestNo filter identifies the order.
    if ((data.requestNo !== undefined && data.requestNo !== requestNo) ||
        (data.payoutRequestNo !== undefined && data.payoutRequestNo !== requestNo) || (payoutOrderNo && payoutOrderNo !== orderNo) ||
        !statuses.includes(data.status) || !data.contactInfo?.contactId) return {outcome: 'OUTCOME_UNKNOWN', requestNo};
    // The order-list schema spells the field "digtalWalletAccountId". Refuse conflicting aliases.
    const contact = data.contactInfo;
    if (walletDigest && contact.digitalWalletAccountId !== undefined && contact.digtalWalletAccountId !== undefined &&
        contact.digitalWalletAccountId !== contact.digtalWalletAccountId) return {outcome:'OUTCOME_UNKNOWN', requestNo};
    const account = contact.digtalWalletAccountId ?? contact.digitalWalletAccountId;
    return {outcome: 'OBSERVED', requestNo, payoutOrderNo: orderNo, providerStatus: data.status, clearingNetworkName: data.clearingNetworkName,
      ...(this.#config.environment === 'sandbox' && {tradeRate: isPositiveRate(data.tradeRate) ? data.tradeRate : null}),
      ...(walletDigest && {memberId:data.memberId, country:contact.bankLocation, feeBorneType:data.feeBorneType,
        paymentPurpose:data.paymentPurpose, usePobo:data.usePobo, walletDigest:account ? walletDigest(account) : null,
        adjustmentReported:Boolean(data.cancelStatus || data.cancelProgress ||
          (data.refundAmount != null && !/^0(?:\.0+)?$/.test(data.refundAmount)))}),
      contactId: positiveId(data.contactInfo?.contactId), funding: fromMajor(data.payoutCurrency, data.payoutAmount),
      received: fromMajor(data.receivedCurrency, data.receivedAmount), fee: fromMajor(data.feeCurrency, data.feeAmount)};
  }
}
