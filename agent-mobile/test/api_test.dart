import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/features/accounts/data/account_repository.dart';
import 'package:npay_agent/features/wallet/bloc/top_up_cubit.dart';

void main() {
  test('native phones use the Npay HTTPS API and desktop uses loopback', () {
    addTearDown(() => debugDefaultTargetPlatformOverride = null);
    for (final platform in [TargetPlatform.android, TargetPlatform.iOS]) {
      debugDefaultTargetPlatformOverride = platform;
      final api = NpayApi();
      expect(api.base, NpayApi.configuredBase);
      api.close();
    }
    debugDefaultTargetPlatformOverride = TargetPlatform.windows;
    expect(NpayApi.defaultBase, NpayApi.localBase);
  });

  test('authenticated mobile calls stay on the configured tunnel', () async {
    var sent = 0;
    final api = NpayApi(
      base: NpayApi.configuredBase,
      client: MockClient((req) async {
        sent++;
        expect(
          req.url.toString(),
          '${NpayApi.configuredBase}/mobile/finxplor/pricing',
        );
        expect(req.followRedirects, isFalse);
        expect(req.headers['Authorization'], 'Bearer fixture-token');
        expect(req.headers['ngrok-skip-browser-warning'], '1');
        return http.Response(
          '',
          307,
          headers: {'location': 'https://other.invalid/'},
        );
      }),
    )..token = 'fixture-token';
    addTearDown(api.close);
    await expectLater(api.request('mobile/finxplor/pricing'), throwsStateError);
    expect(sent, 1);
  });

  test('unapproved tunnel origins are rejected before sending', () async {
    for (final base in [
      NpayApi.configuredBase.replaceFirst('https:', 'http:'),
      NpayApi.configuredBase.replaceFirst('/v1', ':8443/v1'),
      NpayApi.configuredBase.replaceFirst(
        'caramel-unrented-thank',
        'other-tunnel',
      ),
      NpayApi.configuredBase.replaceFirst('https://', 'https://user@'),
    ]) {
      final api = NpayApi(
        base: base,
        client: MockClient((_) async => fail('Unexpected request')),
      );
      await expectLater(api.request('mobile/login', {}), throwsStateError);
      api.close();
    }
  });
  test('AED amounts are exact minor units', () {
    expect(aedMinorUnits('10.01'), '1001');
    expect(aedMinorUnits('0.01'), '1');
    for (final bad in ['0', '-9', '1e2', '2.555']) {
      expect(aedMinorUnits(bad), isNull);
    }
  });
  test('retry after an ambiguous top-up uses the same key', () async {
    final keys = <String>[];
    final api = NpayApi(
      client: MockClient((request) async {
        keys.add(request.headers['Idempotency-Key']!);
        expect(jsonDecode(request.body)['amountMinor'], '1250');
        expect(jsonDecode(request.body)['document'], 'cmVjZWlwdA==');
        return keys.length == 1
            ? http.Response('{}', 503)
            : http.Response(
                '{"id":"test","amountMinor":"1250","status":"pending"}',
                200,
              );
      }),
    );
    final cubit = TopUpCubit(AccountRepository(api));
    await cubit.submit('12.50', '');
    expect(keys, isEmpty);
    await cubit.submit('12.50', 'cmVjZWlwdA==');
    expect(cubit.state.error, isNotNull);
    await cubit.submit('12.5', 'cmVjZWlwdA==');
    expect(cubit.state.sent, isTrue);
    expect(keys[0], keys[1]);
    await cubit.close();
    api.close();
  });
  test(
    'attach to a historical request without creating another top-up',
    () async {
      final api = NpayApi(
        client: MockClient((request) async {
          expect(request.url.path, '/v1/mobile/top-ups/old-id/receipt');
          expect(jsonDecode(request.body), {'document': 'cmVjZWlwdA=='});
          return http.Response('{"id":"old-id","attached":true}', 200);
        }),
      );
      final cubit = TopUpCubit(AccountRepository(api));
      await cubit.submit('', 'cmVjZWlwdA==', existingId: 'old-id');
      expect(cubit.state.sent, isTrue);
      await cubit.close();
      api.close();
    },
  );
}
