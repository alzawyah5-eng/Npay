import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/features/accounts/bloc/session_bloc.dart';
import 'package:npay_agent/features/accounts/data/account_repository.dart';

void main() {
  const principal = {
    'name': 'Test Agent',
    'email': 'agent@example.invalid',
    'role': 'agent',
  };
  const credentials = {'token': 'access', 'refreshToken': 'refresh'};
  http.Response ok(Object data) => http.Response(jsonEncode(data), 200);
  http.Response expired() => http.Response('{"message":"Sign in again."}', 401);

  Future<void> signIn() async {
    final api = NpayApi(
      client: MockClient(
        (_) async => ok({...credentials, 'principal': principal}),
      ),
    );
    await api.login('agent@example.invalid', 'fixture');
    api.close();
  }

  SessionBloc reopen(MockClient client) {
    final api = NpayApi(client: client);
    final bloc = SessionBloc(AccountRepository(api));
    addTearDown(() async {
      await bloc.close();
      api.close();
    });
    return bloc;
  }

  test(
    'cold start rotates expired access, and explicit logout survives restart',
    () async {
      await signIn();
      var refreshes = 0;
      final bloc = reopen(
        MockClient((req) async {
          switch (req.url.pathSegments.last) {
            case 'me':
              return req.headers['Authorization'] == 'Bearer renewed'
                  ? ok(principal)
                  : expired();
            case 'refresh':
              expect(jsonDecode(req.body)['refreshToken'], 'refresh');
              refreshes++;
              return ok({'token': 'renewed', 'refreshToken': 'rotated'});
            case 'logout':
              expect(req.headers['Authorization'], 'Bearer renewed');
              return ok({'signedOut': true});
            default:
              fail('Unexpected request');
          }
        }),
      );
      expect(
        (await bloc.stream.firstWhere((s) => !s.restoring)).account?.email,
        principal['email'],
      );
      expect(refreshes, 1);
      final signedOut = bloc.stream.firstWhere(
        (s) => !s.busy && s.account == null,
      );
      bloc.add(SignOut());
      await signedOut;
      final next = reopen(
        MockClient(
          (_) async => fail('Logged-out startup must not request an account'),
        ),
      );
      expect(
        (await next.stream.firstWhere((s) => !s.restoring)).account,
        isNull,
      );
    },
  );

  test(
    'startup during a service outage retains credentials for retry',
    () async {
      await signIn();
      var online = false;
      final bloc = reopen(
        MockClient((req) async {
          expect(req.headers['Authorization'], 'Bearer access');
          return online ? ok(principal) : http.Response('{}', 503);
        }),
      );
      expect(
        (await bloc.stream.firstWhere((s) => s.error != null)).restoring,
        isTrue,
      );
      online = true;
      final restored = bloc.stream.firstWhere((s) => !s.restoring);
      bloc.add(RestoreSession());
      expect((await restored).account?.role, 'agent');
    },
  );

  test(
    'server-revoked refresh credential returns to sign-in and is removed',
    () async {
      await signIn();
      final bloc = reopen(MockClient((_) async => expired()));
      expect(
        (await bloc.stream.firstWhere((s) => !s.restoring)).account,
        isNull,
      );
      final next = reopen(
        MockClient((_) async => fail('Revoked credential was retained')),
      );
      expect(
        (await next.stream.firstWhere((s) => !s.restoring)).account,
        isNull,
      );
    },
  );
}
