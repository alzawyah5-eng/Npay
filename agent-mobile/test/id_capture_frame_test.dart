import 'dart:typed_data';
import 'dart:ui';
import 'package:flutter_test/flutter_test.dart';
import 'package:npay_agent/features/agent_workspace/presentation/id_capture_frame.dart';

void main() {
  test('padded YUV luma produces a complete grayscale NV21 preview', () {
    final frame = Uint8List.fromList([1, 2, 3, 4, 99, 99, 5, 6, 7, 8]);
    final crop = cropIdPreview(
      frame,
      4,
      2,
      0,
      const Size(4, 2),
      lumaStride: 6,
      packedNv21: false,
    );
    expect(crop.bytes, [1, 2, 3, 4, 5, 6, 7, 8, 128, 128, 128, 128]);
    expect(
      () => cropIdPreview(Uint8List(6), 4, 2, 0, const Size(4, 2)),
      throwsFormatException,
    );
  });
  test(
    'NV21 crop preserves sensor pixels, VU pairs and upright box offsets',
    () {
      const w = 48, h = 32;
      final bytes = Uint8List.fromList(
        List.generate(w * h * 3 ~/ 2, (i) => i % 251),
      );
      for (final rotation in [0, 90, 180, 270]) {
        final crop = cropIdPreview(bytes, w, h, rotation, const Size(19, 12));
        final cw = crop.size.width.toInt(), ch = crop.size.height.toInt();
        final x = (w - cw) ~/ 2, y = (h - ch) ~/ 2;
        expect(x.isEven && y.isEven, isTrue);
        expect(crop.bytes.length, cw * ch * 3 ~/ 2);
        for (var row = 0; row < ch + ch ~/ 2; row++) {
          final src = row < ch
              ? (y + row) * w + x
              : w * h + (y ~/ 2 + row - ch) * w + x;
          expect(
            crop.bytes.sublist(row * cw, (row + 1) * cw),
            bytes.sublist(src, src + cw),
          );
        }
        final upright = rotation % 180 == 0
            ? const Size(w * 1.0, h * 1.0)
            : const Size(h * 1.0, w * 1.0);
        final rotatedCrop = rotation % 180 == 0 ? crop.size : crop.size.flipped;
        expect(rotatedCrop.center(crop.origin), upright.center(Offset.zero));
      }
    },
  );

  test('clear reads shorten the hold only for a stable card', () {
    final hold = IdFrameHold();
    final sample = Uint8List.fromList([40, 60, 80, 100]);
    double read(int time, double x) => hold.observe(
      'id',
      Offset(x, 0.5),
      sample,
      Duration(milliseconds: time),
      clearRead: true,
    );
    expect(read(0, 0.5), 0);
    expect(read(100, 0.5), lessThan(1));
    expect(read(150, 0.5), 1);
    expect(read(180, 0.8), 0);
  });
  test(
    'maps the visible guide into a differently proportioned analysis image',
    () {
      const upright = Size(1200, 1600);
      const preview = Size(900, 1600);
      final guide = idGuideInImage(upright, preview.aspectRatio);
      expect(guide, idCardGuide(preview).shift(const Offset(150, 0)));
      final word = Rect.fromCenter(center: guide.center, width: 80, height: 20);
      const unit = Rect.fromLTWH(0, 0, 1, 1);
      final normalized = mapIdRect(word, guide, unit);
      final drawn = mapIdRect(normalized, unit, idCardGuide(preview));
      expect(drawn.center.dx, closeTo(preview.width / 2, 0.001));
      expect(drawn.center.dy, closeTo(preview.height / 2, 0.001));
      expect(drawn.width, closeTo(word.width, 0.001));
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
      expect(read('front', bright, 150), 0.5);
      hold.miss();
      expect(read('front', still, 300), 0.5);
      expect(read('front', bright, 450), 1);
      expect(read('front', moved, 1600), 0);
      expect(read('front', moved, 1900, x: 0.65), 0);
      expect(read('back', moved, 2300), 0);
      expect(read('back', moved, 5000), 0);
    },
  );
}
