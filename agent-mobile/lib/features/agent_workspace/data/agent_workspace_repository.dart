import '../../../core/api.dart';

typedef WorkspaceRow = Map<String, dynamic>;

String customerLabel(WorkspaceRow row) {
  final code = row['customerCode'] ?? "UIN ending ${row['uinSuffix'] ?? '—'}";
  final name = row['displayName'];
  return name is String && name.trim().isNotEmpty ? '$code · $name' : code;
}

List<WorkspaceRow> ownedBeneficiaries(
  dynamic response,
  String owner, {
  String? route,
  String? optionId,
}) {
  if (owner.isEmpty ||
      response is! Map ||
      response['customerId'] != owner ||
      (optionId != null && response['optionId'] != optionId) ||
      response['items'] is! List) {
    return const [];
  }
  return (response['items'] as List)
      .whereType<WorkspaceRow>()
      .where(
        (row) =>
            row['customerId'] == owner &&
            (route == null || row['route'] == route) &&
            (optionId == null || row['optionId'] == optionId),
      )
      .toList();
}

class WorkspacePage {
  final List<WorkspaceRow> items;
  final Map? next;
  WorkspacePage(WorkspaceRow json)
    : items = List<WorkspaceRow>.from(json['items'] as List),
      next = json['next'];
}

class AgentWorkspaceRepository {
  final NpayApi api;
  AgentWorkspaceRepository(this.api);
  // Scope unfinished entries to this signed-in workspace. Document bytes are never cached.
  final registrationDrafts = <String, WorkspaceRow>{};
  Future<WorkspaceRow> customerOnboardingConfig() async => WorkspaceRow.from(
    await api.request('mobile/workspace/customer-onboarding/config'),
  );
  Future<WorkspaceRow> customerRevision(String caseId) async =>
      WorkspaceRow.from(
        await api.request('mobile/workspace/customers/$caseId/revision'),
      );
  Future<WorkspaceRow> home() async =>
      WorkspaceRow.from(await api.request('mobile/workspace/home'));
  Future<WorkspacePage> records(
    String section, [
    Map? next,
    Map<String, String> filters = const {},
  ]) async {
    final path = Uri(
      path: 'mobile/workspace/$section',
      queryParameters: {
        ...filters,
        if (next != null)
          for (final e in next.entries) e.key.toString(): e.value.toString(),
      },
    );
    return WorkspacePage(WorkspaceRow.from(await api.request(path.toString())));
  }

  Future<WorkspaceRow> sendCustomerPhoneCode(
    String requestId,
    String phone,
  ) async {
    return WorkspaceRow.from(
      await api.request('mobile/workspace/customers/phone-code', {
        'requestId': requestId,
        'phone': phone,
      }, requestId),
    );
  }

  Future<WorkspaceRow> sendExistingCustomerPhoneCode(
    String customerId,
    String requestId,
  ) async => WorkspaceRow.from(
    await api.request('mobile/workspace/customers/phone-code', {
      'requestId': requestId,
      'customerId': customerId,
    }, requestId),
  );

  Future<void> verifyExistingCustomerPhoneCode(
    String customerId,
    String requestId,
    String code,
  ) async {
    await api.request('mobile/workspace/customers/phone-code/verify', {
      'requestId': requestId,
      'customerId': customerId,
      'code': code,
    }, requestId);
  }

  Future<void> verifyCustomerPhoneCode(
    String requestId,
    String phone,
    String code,
  ) async {
    await api.request('mobile/workspace/customers/phone-code/verify', {
      'requestId': requestId,
      'phone': phone,
      'code': code,
    }, requestId);
  }

  Future<WorkspaceRow> customerPhoneCodeStatus(String requestId) async {
    return WorkspaceRow.from(
      await api.request('mobile/workspace/customers/phone-code/status', {
        'requestId': requestId,
      }),
    );
  }

  Future<String> registerStagingCustomer(String key, String? revision) async {
    final result = await api.request('mobile/workspace/staging-customer', {
      'revision': ?revision,
    }, key);
    return result['caseId'] as String;
  }

  Future<String> registerCustomer(
    String requestId,
    Map<String, String> profile,
    String front,
    String back,
    String? revision,
  ) async {
    final r = await api.request('mobile/workspace/customers', {
      'consent': true,
      'profile': profile,
      'front': front,
      'back': back,
      'revision': ?revision,
    }, requestId);
    return r['caseId'] as String;
  }

  Future<void> language(String value) async {
    await api.request('mobile/workspace/language', {'language': value});
  }
}
