import '../../../core/api.dart';

class Account {
  const Account(this.name, this.email, this.role);
  final String name, email, role;
  factory Account.fromJson(Map data) =>
      Account(data['name'], data['email'], data['role']);
}

class AccountRepository {
  AccountRepository(this.api);
  final NpayApi api;
  Future<Account> login(String email, String password) async =>
      Account.fromJson(await api.login(email, password));
  Future<void> logout() => api.logout();
  Future<Account?> agent() async {
    final data = await api.request('mobile/agent');
    return data['agent'] == null ? null : Account.fromJson(data['agent']);
  }

  Future<Account> onboard(Map<String, dynamic> fields) async =>
      Account.fromJson((await api.request('mobile/agent', fields))['agent']);
  Future<void> topUp(String minor, String key) async {
    final result = await api.request('mobile/top-ups', {
      'amountMinor': minor,
    }, key);
    if (result['status'] != 'pending') {
      throw StateError('Could not confirm your request.');
    }
  }
}
