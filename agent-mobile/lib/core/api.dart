import 'dart:convert';
import 'dart:math';
import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class _Unauthorized extends StateError {
  _Unauthorized(super.message);
}

class NpayApi {
  final http.Client client;
  final String base;
  String? token;
  String? _refreshToken;
  Future<void>? _refreshing;
  final _storage = const FlutterSecureStorage();
  String get _storageKey => 'npay-session-${base64Url.encode(utf8.encode(base))}';
  void Function()? onSessionExpired;

  NpayApi({http.Client? client, String? base})
    : base = base ?? defaultBase,
      client = client ?? http.Client();

  static const localBase = 'https://npay.nukhbapay.com/v1';
  static const configuredBase = String.fromEnvironment(
    'NPAY_API_URL',
    defaultValue: 'https://npay.nukhbapay.com/v1',
  );
  static String get defaultBase {
    final mobilePlatform =
        !kIsWeb &&
        (defaultTargetPlatform == TargetPlatform.android ||
            defaultTargetPlatform == TargetPlatform.iOS);
    if (mobilePlatform && configuredBase.isNotEmpty) return configuredBase;
    return localBase;
  }

  String key() {
    final random = Random.secure();
    final bytes = List.generate(16, (_) => random.nextInt(256));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    final hex = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
    return [
      hex.substring(0, 8),
      hex.substring(8, 12),
      hex.substring(12, 16),
      hex.substring(16, 20),
      hex.substring(20),
    ].join('-');
  }

  Future<dynamic> request(
    String path, [
    Map<String, dynamic>? body,
    String? requestKey,
  ]) async {
    final sent = token;
    try {
      return await _send(path, body, requestKey);
    } on _Unauthorized catch (e) {
      if (sent == null || e.message != 'Sign in again.') rethrow;
      if (sent == token) {
        if (_refreshToken == null) {
          await _expire();
          rethrow;
        }
        await (_refreshing ??= _rotate().whenComplete(() => _refreshing = null));
      }
      if (token == null) rethrow;
      return _send(path, body, requestKey);
    }
  }

  Future<void> _expire() async {
    token = null;
    _refreshToken = null;
    await _storage.delete(key: _storageKey);
    onSessionExpired?.call();
  }

  Future<void> _rotate() async {
    try {
      final data = await _send('mobile/refresh', {'refreshToken': _refreshToken});
      await _save(data);
    } on _Unauthorized {
      await _expire();
      rethrow;
    }
  }

  Future<void> _save(dynamic data) async {
    final access = data['token'] as String;
    final refresh = data['refreshToken'] as String?;
    await _storage.write(key: _storageKey, value: jsonEncode([access, refresh]));
    token = access;
    _refreshToken = refresh;
  }

  Future<Map<String,dynamic>?> restore() async {
    final saved = await _storage.read(key: _storageKey);
    if (saved == null) return null;
    final pair = jsonDecode(saved) as List;
    token = pair.first as String;
    _refreshToken = pair.last as String?;
    try {
      return Map<String,dynamic>.from(await request('mobile/me'));
    } on _Unauthorized {
      if (token == null) return null;
      rethrow;
    }
  }

  Future<dynamic> _send(
    String path, [
    Map<String, dynamic>? body,
    String? requestKey,
  ]) async {
    final uri = Uri.parse('$base/$path');
    final configuredOrigin = configuredBase.isEmpty
        ? null
        : Uri.tryParse(configuredBase)?.origin;
    final isConfiguredTls =
        uri.scheme == 'https' && uri.origin == configuredOrigin;
    // ngrok's free HTTPS domains return an HTML interstitial to API clients
    // unless this header is present. Scope it to the explicitly configured
    // Npay tunnel; never send it to other hosts.
    final isConfiguredNgrokFreeTunnel =
        isConfiguredTls && uri.host.endsWith('.ngrok-free.dev');
    final isLocal =
        uri.scheme == 'http' &&
        ['localhost', '10.0.2.2', '127.0.0.1'].contains(uri.host);
    if ((!isConfiguredTls && !isLocal) || uri.userInfo.isNotEmpty) {
      throw StateError('Use the configured Npay API address.');
    }
    final canRetry = body == null;
    http.Response response;
    for (var attempt = 0; ; attempt++) {
      final request = http.Request(body == null ? 'GET' : 'POST', uri)
        ..followRedirects = false
        ..headers.addAll({
          'Accept': 'application/json',
          if (isConfiguredNgrokFreeTunnel) 'ngrok-skip-browser-warning': '1',
          if (body != null) 'Content-Type': 'application/json',
          if (token != null) 'Authorization': 'Bearer $token',
          'Idempotency-Key': ?requestKey,
        });
      if (body != null) request.body = jsonEncode(body);
      try {
        response = await client
            .send(request)
            .then(http.Response.fromStream)
            .timeout(const Duration(seconds: 15));
      } on TimeoutException {
        if (canRetry && attempt == 0) {
          await Future<void>.delayed(const Duration(milliseconds: 500));
          continue;
        }
        throw StateError(
          'Could not reach Npay. Check your connection and try again.',
        );
      } on http.ClientException {
        if (canRetry && attempt == 0) {
          await Future<void>.delayed(const Duration(milliseconds: 500));
          continue;
        }
        throw StateError(
          'Could not reach Npay. Check your connection and try again.',
        );
      }
      if (canRetry &&
          attempt == 0 &&
          [502, 503, 504].contains(response.statusCode)) {
        await Future<void>.delayed(const Duration(milliseconds: 500));
        continue;
      }
      break;
    }
    if (isConfiguredTls &&
        response.statusCode >= 300 &&
        response.statusCode < 400) {
      throw StateError('The Npay API returned an unexpected redirect.');
    }
    if ([502, 503, 504].contains(response.statusCode)) {
      throw StateError('The Npay service is temporarily unavailable. Please try again shortly.');
    }
    final dynamic data;
    try {
      data = jsonDecode(response.body);
    } on FormatException {
      throw StateError('The Npay API returned an unexpected response.');
    }
    if (response.statusCode == 401) {
      throw _Unauthorized(data is Map && data['message'] is String
          ? data['message'] : 'Authentication failed.');
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw StateError(
        data is Map && data['message'] is String
            ? data['message']
            : 'Npay could not complete the request.',
      );
    }
    return data;
  }

  Future<Map<String, dynamic>> login(
    String email,
    String password, [
    String? code,
  ]) async {
    token = null;
    final data = await _send('mobile/login', {
      'refreshSession': true,
      'rememberDevice': true,
      'email': email.trim(),
      'password': password,
      'code': ?code,
    });
    final principal = data['principal'];
    if (principal is! Map ||
        !['agent', 'admin'].contains(principal['role']) ||
        data['token'] is! String ||
        (data['token'] as String).isEmpty) {
      throw StateError('Invalid sign-in response.');
    }
    await _save(data);
    return Map<String, dynamic>.from(principal);
  }

  Future<void> logout() async {
    try {
      await _refreshing;
      await _send('mobile/logout', {});
    } finally {
      token = null;
      _refreshToken = null;
      await _storage.delete(key: _storageKey);
    }
  }

  void close() {
    token = null;
    client.close();
  }
}

String? aedMinorUnits(String input) => twoDecimalMinorUnits(input);

String? twoDecimalMinorUnits(String input) {
  final text = input.trim();
  if (!RegExp(r'^\d{1,10}(?:\.\d{1,2})?$').hasMatch(text)) return null;
  final parts = text.split('.');
  final minor =
      BigInt.parse(parts.first) * BigInt.from(100) +
      BigInt.parse((parts.length == 2 ? parts.last : '').padRight(2, '0'));
  return minor > BigInt.zero ? minor.toString() : null;
}
