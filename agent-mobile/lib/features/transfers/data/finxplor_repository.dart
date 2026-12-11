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
  final value = BigInt.parse(money['amountMinor']),
      n = value.abs(),
      divisor = BigInt.from(100);
  return '${money['currency']} ${value.isNegative ? '-' : ''}${n ~/ divisor}.${(n % divisor).toString().padLeft(2, '0')}';
}

class SandboxDraft {
  SandboxDraft(Map data)
    : id = data['id'],
      receive = displayMoney(data['agentPrice']?['receive'] ?? data['receive']),
      source = displayMoney(data['source']),
      currency = data['receive']['currency'],
      method = data['deliveryMethod'],
      institution = data['institution'],
      rate = data['agentPrice']?['rate'] ?? data['exchangeRate'],
      publishedSource = data['agentPrice']?['source'],
      review = data['review'],
      observedAt = DateTime.parse(data['observedAt']).toLocal();
  final String id, receive, source, currency, method, institution, rate;
  final String? review, publishedSource;
  final DateTime observedAt;
}

class TrialReadiness {
  const TrialReadiness(this.blockers, this.terms, this.order);
  final List<String> blockers;
  final Map? terms, order;
}

class FinxplorRepository {
  FinxplorRepository(this.api);
  final NpayApi api;
  Future<PublishedRate?> agentRate(TransferCountry country) async {
    final response = await api.request('mobile/finxplor/pricing');
    for (final entry in response['rates']) {
      if (entry['currency'] == country.currency) return PublishedRate(entry);
    }
    return null;
  }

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
  Future<Map> submit(String id, String termsDigest) async => await api.request(
    'mobile/finxplor/drafts/$id/submit',
    {'termsDigest': termsDigest},
    id,
  );

  Future<TrialReadiness> readiness(String id) async {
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
    return TrialReadiness(
      [
        for (final reason in result['blockers'])
          messages[reason] ?? 'Administrator review required ($reason).',
      ],
      result['submittable'] == true ? result['terms'] : null,
      result['trial'],
    );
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
      receive = displayMoney(data['agentPrice']?['receive'] ?? data['receive']),
      rate = data['agentPrice']?['rate'] ?? data['exchangeRate'],
      publishedSource = data['agentPrice']?['source'];
  final String source, receive, rate;
  final String? publishedSource;
}

class PublishedRate {
  PublishedRate(Map entry)
    : id = entry['id'],
      rate = entry['rate'],
      source = entry['source'],
      expiresAt = DateTime.parse(entry['expiresAt']).toLocal();
  final String id, rate, source;
  final DateTime expiresAt;
}
