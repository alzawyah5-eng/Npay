// From Uiverse.io by Nawsome - https://uiverse.io/Nawsome/blue-dragon-70
// MIT License, Copyright (c) Nawsome

import 'dart:async';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/features/agent_workspace/data/agent_workspace_repository.dart';
import 'package:npay_agent/features/agent_workspace/presentation/beneficiaries.dart';
import 'package:npay_agent/main.dart';
import 'package:npay_agent/shared/npay_loader.dart';

// Capture only the painted mark so the comparison is independent of the OS,
// typeface, and background. Sample positions below use the source SVG view box.
Future<Uint8List> frame(WidgetTester tester) async {
  final layer = tester.renderObject<RenderRepaintBoundary>(
    find
        .descendant(
          of: find.byType(NpayLoader),
          matching: find.byType(RepaintBoundary),
        )
        .first,
  );
  final image = layer.toImageSync();
  try {
    final pixels = await tester.runAsync(
      () => image.toByteData(format: ui.ImageByteFormat.rawRgba),
    );
    return pixels!.buffer.asUint8List(
      pixels.offsetInBytes,
      pixels.lengthInBytes,
    );
  } finally {
    image.dispose();
  }
}

List<int> pixel(Uint8List rgba, int width, int x, int y) {
  final index = 4 * ((y * width ~/ 1024) * width + x * width ~/ 1024);
  return rgba.sublist(index, index + 4);
}

void main() {
  testWidgets(
    'startup paints the reference holds, eased split and four-second loop, then opens welcome',
    (tester) async {
      final startup = Completer<void>();
      await tester.pumpWidget(NpayApp(startup: startup.future));
      await tester.pump();
      expect(find.bySemanticsLabel('Loading'), findsOneWidget);
      final rest = await frame(tester);
      expect(pixel(rest, 160, 256, 385), [245, 243, 232, 255]);
      expect(pixel(rest, 160, 95, 385).last, 0);
      expect(pixel(rest, 160, 500, 340).last, 0);
      await tester.pump(const Duration(milliseconds: 640));
      expect(await frame(tester), orderedEquals(rest));
      // Halfway between the first two motion stops. CSS ease has moved the
      // top-left fragment far enough to cover x=95, which linear easing misses.
      await tester.pump(const Duration(milliseconds: 131));
      final split = await frame(tester);
      expect(pixel(split, 160, 95, 385), [245, 243, 232, 255]);
      expect(pixel(split, 160, 256, 385).last, 0);
      await tester.pump(const Duration(milliseconds: 2749)); // 88%
      expect(await frame(tester), orderedEquals(rest));
      await tester.pump(const Duration(milliseconds: 480));
      expect(await frame(tester), orderedEquals(rest));
      await tester.pump(const Duration(milliseconds: 771));
      expect(await frame(tester), orderedEquals(split));
      startup.complete();
      await tester.pumpAndSettle();
      expect(find.byType(NpayLoader), findsNothing);
      expect(find.text('Welcome to Npay.'), findsOneWidget);
      expect(find.widgetWithText(FilledButton, 'Sign in'), findsOneWidget);
    },
  );

  testWidgets(
    'reduced motion restores the uncut green N and stops scheduling frames',
    (tester) async {
      Widget screen(bool reduce) => MaterialApp(
        home: MediaQuery(
          data: MediaQueryData(disableAnimations: reduce),
          child: const NpayLoader(),
        ),
      );
      await tester.pumpWidget(screen(false));
      await tester.pump();
      final rest = await frame(tester);
      expect(pixel(rest, 72, 256, 385), [23, 78, 61, 255]);
      await tester.pump(const Duration(milliseconds: 900));
      expect(await frame(tester), isNot(orderedEquals(rest)));
      await tester.pumpWidget(screen(true));
      await tester.pumpAndSettle();
      expect(await frame(tester), orderedEquals(rest));
      expect(tester.binding.hasScheduledFrame, isFalse);
      expect(find.bySemanticsLabel('Loading'), findsOneWidget);
    },
  );

  testWidgets(
    'beneficiary page replaces pending requests with retry or results',
    (tester) async {
      var response = Completer<http.Response>();
      final api = NpayApi(client: MockClient((_) => response.future));
      addTearDown(api.close);
      await tester.pumpWidget(
        MaterialApp(
          home: BeneficiariesPage(AgentWorkspaceRepository(api), 'fixture'),
        ),
      );
      expect(find.byType(NpayLoader), findsOneWidget);
      response.complete(http.Response('{}', 503));
      await tester.pumpAndSettle();
      expect(find.byType(NpayLoader), findsNothing);
      response = Completer<http.Response>();
      await tester.tap(find.text('Retry loading beneficiaries'));
      await tester.pump();
      expect(find.byType(NpayLoader), findsOneWidget);
      response.complete(http.Response('{"items":[]}', 200));
      await tester.pumpAndSettle();
      expect(find.byType(NpayLoader), findsNothing);
      expect(find.text('No beneficiaries for this customer.'), findsOneWidget);
    },
  );
}
