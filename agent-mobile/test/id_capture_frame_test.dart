import 'dart:typed_data';
import 'dart:ui';
import 'package:flutter_test/flutter_test.dart';
import 'package:npay_agent/features/agent_workspace/presentation/id_capture_frame.dart';

void main() {
  test(
    'maps the visible guide into a differently proportioned analysis image',
    () {
      const upright = Size(1200, 1600);
      const preview = Size(900, 1600);
      final guide = idGuideInImage(upright, preview.aspectRatio);
      expect(guide, idCardGuide(preview).shift(const Offset(150, 0)));
      expect(
        insideIdGuide(
          Rect.fromCenter(center: guide.center, width: 100, height: 20),
          guide,
        ),
        isTrue,
      );
      expect(
        insideIdGuide(
          Rect.fromLTWH(guide.left - 40, guide.top, 100, 20),
          guide,
        ),
        isFalse,
      );
    },
  );

  test('reads the same guide texture and card edges after sensor rotation', () {
    const width = 320, height = 480;
    final guide = idCardGuide(const Size(width * 1.0, height * 1.0));
    final upright = Uint8List(width * height);
    final sensor = Uint8List((height + 8) * width);
    for (var y = 0; y < height; y++) {
      for (var x = 0; x < width; x++) {
        final value = guide.contains(Offset(x.toDouble(), y.toDouble()))
            ? 140 + (x + y) % 32
            : 40;
        upright[y * width + x] = value;
        sensor[(width - 1 - x) * (height + 8) + y] = value;
      }
    }
    final a = IdFrameLuma(upright, width, height, width, 0);
    final b = IdFrameLuma(sensor, height, width, height + 8, 90);
    expect(b.sample(guide), orderedEquals(a.sample(guide)));
    expect(b.hasCardEdges(guide), isTrue);
    expect(
      IdFrameLuma(
        Uint8List(width * height),
        width,
        height,
        width,
        0,
      ).hasCardEdges(guide),
      isFalse,
    );
  });

  test(
    'holds through exposure changes and restarts for motion or a new side',
    () {
      final hold = IdFrameHold();
      final still = Uint8List.fromList([70, 180, 70, 180]);
      final bright = Uint8List.fromList([90, 200, 90, 200]);
      final moved = Uint8List.fromList([180, 70, 180, 70]);
      double read(String key, Uint8List s, int ms, {double x = 0.5}) =>
          hold.observe(key, Offset(x, 0.5), s, Duration(milliseconds: ms));
      expect(read('front', still, 0), 0);
      expect(read('front', bright, 450), 0.5);
      hold.miss();
      expect(read('front', still, 900), 0.5);
      expect(read('front', bright, 1350), 1);
      expect(read('front', moved, 1600), 0);
      expect(read('front', moved, 1900, x: 0.65), 0);
      expect(read('back', moved, 2300), 0);
      expect(read('back', moved, 5000), 0);
    },
  );
}
