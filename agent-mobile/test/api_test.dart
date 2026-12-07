import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/features/accounts/data/account_repository.dart';
import 'package:npay_agent/features/wallet/bloc/top_up_cubit.dart';

void main() {
  testWidgets(
    'Android chooses USB loopback on a phone and the host alias on an emulator',
    (tester) async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      const channel = MethodChannel('npay/local_network');
      final messenger = tester.binding.defaultBinaryMessenger;
      var emulator = false;
      messenger.setMockMethodCallHandler(channel, (call) async {
        expect(call.method, 'isAndroidEmulator');
        return emulator;
      });
      try {
        expect(await NpayApi.deviceBase(), 'http://127.0.0.1:4100/v1');
        emulator = true;
        expect(await NpayApi.deviceBase(), 'http://10.0.2.2:4100/v1');
      } finally {
        messenger.setMockMethodCallHandler(channel, null);
        debugDefaultTargetPlatformOverride = null;
      }
    },
  );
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
        return keys.length == 1
            ? http.Response('{}', 503)
            : http.Response('{"status":"pending"}', 200);
      }),
    );
    final cubit = TopUpCubit(AccountRepository(api));
    await cubit.submit('12.50');
    expect(cubit.state.error, isNotNull);
    await cubit.submit('12.5');
    expect(cubit.state.sent, isTrue);
    expect(keys[0], keys[1]);
    await cubit.close();
    api.close();
  });
}
