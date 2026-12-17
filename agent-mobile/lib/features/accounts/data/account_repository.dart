import '../../../core/api.dart';

class Account {
  const Account(this.name, this.email, this.role, [this.agentCode]);
  final String? agentCode;
  final String name, email, role;
  factory Account.fromJson(Map data) =>
      Account(data['name'], data['email'], data['role'], data['agentCode']);
}

class AccountRepository {
  AccountRepository(this.api);
  final NpayApi api;
  Future<Account?> restore() async {
    final principal = await api.restore();
    return principal == null ? null : Account.fromJson(principal);
  }

  Future<Account> login(String email, String password, [String? code]) async =>
      Account.fromJson(await api.login(email, password, code));
  Future<void> logout() => api.logout();
  Future<Account?> agent() async {
    final data = await api.request('mobile/agent');
    return data['agent'] == null ? null : Account.fromJson(data['agent']);
  }

  Future<Account> onboard(Map<String, dynamic> fields) async =>
      Account.fromJson((await api.request('mobile/agent', fields))['agent']);
  Future<List<Map<String, dynamic>>> missingReceipts() async {
    final data = await api.request('mobile/top-ups/missing-receipts');
    return List<Map<String, dynamic>>.from(data['items']);
  }

  Future<void> attachReceipt(String id, String document) async {
    final data = await api.request('mobile/top-ups/$id/receipt', {
      'document': document,
    });
    if (data['attached'] != true || data['id'] != id) {
      throw StateError('Could not confirm the upload.');
    }
  }

  Future<void> topUp(String minor, String key, String document) async {
    final result = await api.request('mobile/top-ups', {
      'amountMinor': minor,
      'document': document,
    }, key);
    if (result['id'] is! String || result['amountMinor'] != minor) {
      throw StateError('Could not confirm your request.');
    }
  }
}
