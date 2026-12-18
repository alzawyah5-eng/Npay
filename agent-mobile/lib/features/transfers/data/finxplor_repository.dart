import '../../../core/api.dart';

const simulatedAedServiceFeeMinor = 500;

enum TransferCountry {
  bangladesh('Bangladesh', 'BDT'),
  pakistan('Pakistan', 'PKR'),
  india('India', 'INR');

  const TransferCountry(this.name, this.currency);
  final String name, currency;
}

class TransferOption {
  TransferOption(Map data, {required this.country, this.estimateOnly = false})
    : id = data['optionId'],
      method = data['deliveryMethod'],
      institution = data['label'],
      branch = data['branch'];
  final String id, method, institution, branch;
  final TransferCountry country;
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
      sourceCurrency = data['source']['currency'],
      method = data['deliveryMethod'],
      institution = data['institution'],
      rate = data['agentPrice']?['rate'] ?? data['exchangeRate'],
      publishedSource = data['agentPrice']?['source'],
      simulation = data['simulation'],
      branch = data['branch'] ?? '',
      review = data['review'],
      observedAt = DateTime.parse(data['observedAt']).toLocal();
  final String id, receive, source, currency, method, institution, rate;
  final String? review, publishedSource;
  final DateTime observedAt;
  final String branch, sourceCurrency;
  final Map? simulation;
}

class TrialReadiness {
  const TrialReadiness(this.blockers, this.terms, this.order);
  final List<String> blockers;
  final Map? terms, order;
}

class FinxplorRepository {
  FinxplorRepository(this.api);
  final NpayApi api;
  Future<PublishedRate?> agentRate(String currency, String baseCurrency) async {
    final response = await api.request(
      'mobile/finxplor/pricing?baseCurrency=$baseCurrency',
    );
    for (final entry in response['rates']) {
      if ((entry['baseCurrency'] ?? 'USD') == baseCurrency &&
          entry['currency'] == currency) {
        return PublishedRate(entry);
      }
    }
    return null;
  }

  Future<List<TransferOption>> options(TransferCountry country) async {
    final catalogue = await deliveryOptions();
    return [
      for (final item in catalogue)
        if (item.country == country) item.option,
    ];
  }

  Future<List<({TransferCountry country, TransferOption option})>>
  deliveryOptions() async {
    final data = await api.request('mobile/finxplor/routes');
    final result = <({TransferCountry country, TransferOption option})>[];
    final seen = <String>{};
    for (final estimate in [false, true]) {
      for (final row
          in data[estimate ? 'estimateOptions' : 'options'] ?? const []) {
        final country = TransferCountry.values
            .where((c) => c.currency == row['currency'])
            .firstOrNull;
        if (country != null && seen.add(row['optionId'])) {
          result.add((
            country: country,
            option: TransferOption(
              row,
              country: country,
              estimateOnly: estimate,
            ),
          ));
        }
      }
    }
    return result;
  }

  Future<TransferEstimate> estimate(Map<String, dynamic> body) async =>
      TransferEstimate(await api.request('mobile/finxplor/estimates', body));

  Future<SandboxDraft> requestReview(
    Map<String, dynamic> body,
    String key,
  ) async => SandboxDraft(
    await api.request('mobile/finxplor/simulation-quotes', body, key),
  );
  Future<SandboxDraft> simulationStep(String id, String stage) async =>
      SandboxDraft(
        await api.request('mobile/finxplor/simulation-quotes/$id/steps', {
          'stage': stage,
        }),
      );
  Future<Map> submit(String id, String termsDigest) async => await api.request(
    'mobile/finxplor/drafts/$id/submit',
    {'termsDigest': termsDigest},
    id,
  );

  Future<TrialReadiness> readiness(String id) async {
    final result = await api.request('mobile/finxplor/drafts/$id/readiness');
    const messages = {
      'DRAFT_DECLINED': 'The administrator declined this draft.',
      'CUSTOMER_PAYOUT_UNAVAILABLE':
          'This sandbox route can estimate pricing. Customer payout terms and execution are unavailable.',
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

  Future<List<SandboxDraft>> history(
    TransferCountry country,
    String customerId,
  ) async {
    final data = await api.request(
      'mobile/finxplor/drafts?currency=${country.currency}&customerId=${Uri.encodeQueryComponent(customerId)}',
    );
    return [
      for (final row in data['drafts'])
        if (row['receive']['currency'] == country.currency &&
            row['customerId'] == customerId)
          SandboxDraft(row),
    ];
  }
}

class TransferEstimate {
  TransferEstimate(Map data)
    : source = displayMoney(data['source']),
      fee = displayMoney(data['fee']),
      total = displayMoney(data['totalDebit']),
      receiveMinor =
          (data['agentPrice']?['receive'] ?? data['receive'])['amountMinor'],
      receive = displayMoney(data['agentPrice']?['receive'] ?? data['receive']),
      rate = data['agentPrice']?['rate'] ?? data['exchangeRate'],
      publishedSource = data['agentPrice']?['source'];
  final String source, receive, receiveMinor, rate, fee, total;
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

  BigInt estimateMinor(BigInt sourceMinor) {
    final parts = rate.split('.');
    final scale = BigInt.from(10).pow(parts.length == 2 ? parts[1].length : 0);
    final numerator = sourceMinor * BigInt.parse(parts.join());
    return (numerator + scale ~/ BigInt.two) ~/ scale;
  }
}
