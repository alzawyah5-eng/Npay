import 'dart:convert';
import 'dart:math';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

class NpayApi {
  final http.Client client;
  final String base;
  String? token;
  void Function()? onSessionExpired;

  NpayApi({http.Client? client, String? base})
    : base = base ?? defaultBase,
      client = client ?? http.Client();

  static const localBase = 'http://127.0.0.1:4100/v1';
  static const configuredBase = String.fromEnvironment('NPAY_API_URL');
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
    final sentToken = token;
    final request = http.Request(body == null ? 'GET' : 'POST', uri)
      ..followRedirects = !isConfiguredTls
      ..headers.addAll({
        'Accept': 'application/json',
        if (isConfiguredNgrokFreeTunnel) 'ngrok-skip-browser-warning': '1',
        if (body != null) 'Content-Type': 'application/json',
        if (token != null) 'Authorization': 'Bearer $token',
        'Idempotency-Key': ?requestKey,
      });
    if (body != null) request.body = jsonEncode(body);
    final response = await client
        .send(request)
        .then(http.Response.fromStream)
        .timeout(const Duration(seconds: 15));
    if (isConfiguredTls &&
        response.statusCode >= 300 &&
        response.statusCode < 400) {
      throw StateError('The Npay API returned an unexpected redirect.');
    }
    if (response.statusCode == 401 && sentToken != null && token == sentToken) {
      token = null;
      onSessionExpired?.call();
    }
    final data = jsonDecode(response.body);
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
    final data = await request('mobile/login', {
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
    token = data['token'];
    return Map<String, dynamic>.from(principal);
  }

  Future<void> logout() async {
    try {
      await request('mobile/logout', {});
    } finally {
      token = null;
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
