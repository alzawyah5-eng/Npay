import '../../../core/api.dart';

enum TransferCountry {
  bangladesh('Bangladesh', 'BDT'),
  pakistan('Pakistan', 'PKR'),
  india('India', 'INR');

  const TransferCountry(this.name, this.currency);
  final String name, currency;
}

class TransferOption {
  TransferOption(Map data, {this.estimateOnly = false})
    : id = data['optionId'],
      method = data['deliveryMethod'],
      institution = data['label'],
      branch = data['branch'];
  final String id, method, institution, branch;
  final bool estimateOnly;
  String get label => [
    method == 'BankAccount' ? 'Bank account' : method,
    institution,
    if (branch.isNotEmpty) branch,
  ].join(' · ');
}

String displayMoney(Map money) {
  final n = BigInt.parse(money['amountMinor']), divisor = BigInt.from(100);
  return '${money['currency']} ${n ~/ divisor}.${(n % divisor).toString().padLeft(2, '0')}';
}

class SandboxDraft {
  SandboxDraft(Map data)
    : id = data['id'],
      receive = displayMoney(data['receive']),
      source = displayMoney(data['source']),
      currency = data['receive']['currency'],
      method = data['deliveryMethod'],
      institution = data['institution'],
      rate = data['exchangeRate'],
      review = data['review'],
      observedAt = DateTime.parse(data['observedAt']).toLocal();
  final String id, receive, source, currency, method, institution, rate;
  final String? review;
  final DateTime observedAt;
}

class FinxplorRepository {
  FinxplorRepository(this.api);
  final NpayApi api;
  Future<List<TransferOption>> options(TransferCountry country) async {
    final data = await api.request('mobile/finxplor/routes');
    return [
      for (final row in data['options'])
        if (row['currency'] == country.currency) TransferOption(row),
      for (final row in data['estimateOptions'] ?? const [])
        if (row['currency'] == country.currency)
          TransferOption(row, estimateOnly: true),
    ];
  }

  Future<TransferEstimate> estimate(Map<String, dynamic> body) async =>
      TransferEstimate(await api.request('mobile/finxplor/estimates', body));

  Future<SandboxDraft> create(Map<String, dynamic> body, String key) async =>
      SandboxDraft(await api.request('mobile/finxplor/drafts', body, key));
  Future<List<String>> readiness(String id) async {
    final result = await api.request('mobile/finxplor/drafts/$id/readiness');
    const messages = {
      'DRAFT_DECLINED': 'The administrator declined this draft.',
      'FIXTURE_REFERENCES_REQUIRED':
          'Provide synthetic sender and recipient references in a new draft.',
      'SANDBOX_FIXTURE_FILE_REQUIRED':
          'The backend needs the Finxplor sandbox fixture file.',
      'MATCHING_FIXTURE_REQUIRED':
          'The selected route needs a matching sandbox fixture.',
      'INVALID_SANDBOX_FIXTURE':
          'The configured sandbox fixture needs correction.',
      'FIRM_PRICING_REQUIRED':
          'A binding fee and final USD debit are required.',
    };
    return [
      for (final reason in result['blockers'])
        messages[reason] ?? 'Administrator review required.',
    ];
  }

  Future<List<SandboxDraft>> history(TransferCountry country) async {
    final data = await api.request(
      'mobile/finxplor/drafts?currency=${country.currency}',
    );
    return [
      for (final row in data['drafts'])
        if (row['receive']['currency'] == country.currency) SandboxDraft(row),
    ];
  }
}

class TransferEstimate {
  TransferEstimate(Map data)
    : source = displayMoney(data['source']),
      receive = displayMoney(data['receive']),
      rate = data['exchangeRate'];
  final String source, receive, rate;
}
