import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui';

/// Shared by the overlay and the camera analysis, in upright preview space.
Rect idCardGuide(Size size) {
  const aspect = 85.6 / 53.98;
  final width = math.min(size.width * 0.90, size.height * 0.84 * aspect);
  return Rect.fromCenter(
    center: size.center(Offset.zero),
    width: width,
    height: width / aspect,
  );
}

Rect idGuideInImage(Size upright, double previewAspect) {
  final width = math.min(upright.width, upright.height * previewAspect);
  final preview = Rect.fromCenter(
    center: upright.center(Offset.zero),
    width: width,
    height: width / previewAspect,
  );
  return idCardGuide(preview.size).shift(preview.topLeft);
}

Rect mapIdRect(Rect box, Rect from, Rect to) => Rect.fromLTRB(
  to.left + (box.left - from.left) * to.width / from.width,
  to.top + (box.top - from.top) * to.height / from.height,
  to.left + (box.right - from.left) * to.width / from.width,
  to.top + (box.bottom - from.top) * to.height / from.height,
);

bool insideIdGuide(Rect text, Rect guide) {
  if (text.isEmpty || !guide.contains(text.center)) return false;
  final overlap = guide.intersect(text);
  return overlap.width * overlap.height >= text.width * text.height * 0.9;
}

/// Crop the centered guide in sensor space before passing NV21 to ML Kit.
/// Equal, even margins keep the VU pairs aligned and the crop centered after
/// any quarter-turn. Keep a small border for words near the guide edges.
({Uint8List bytes, Size size, Offset origin}) cropIdPreview(
  Uint8List bytes,
  int width,
  int height,
  int rotation,
  Size guide, {
  int? lumaStride,
  bool packedNv21 = true,
}) {
  final stride = lumaStride ?? width;
  if (width <= 0 ||
      height <= 0 ||
      width.isOdd ||
      height.isOdd ||
      stride < width ||
      bytes.length < (height - 1) * stride + width) {
    throw const FormatException('Incomplete camera luminance plane');
  }
  final sideways = rotation % 180 != 0;
  final target = sideways ? guide.flipped : guide;
  final x = math.max(0, (width - target.width * 1.08).floor() ~/ 4 * 2);
  final y = math.max(0, (height - target.height * 1.08).floor() ~/ 4 * 2);
  final w = width - 2 * x, h = height - 2 * y;
  final cropped = Uint8List(w * h * 3 ~/ 2);
  var dest = 0;
  // OCR only needs luminance. Flexible YUV frames can carry chroma in
  // separate planes. Supply neutral VU samples for that layout.
  final copyChroma =
      packedNv21 && stride == width && bytes.length >= width * height * 3 ~/ 2;
  for (var row = 0; row < (copyChroma ? h + h ~/ 2 : h); row++) {
    final src = row < h
        ? (row + y) * stride + x
        : (height + y ~/ 2 + row - h) * width + x;
    cropped.setRange(dest, dest + w, bytes, src);
    dest += w;
  }
  if (!copyChroma) cropped.fillRange(dest, cropped.length, 128);
  return (
    bytes: cropped,
    size: Size(w.toDouble(), h.toDouble()),
    origin: sideways
        ? Offset(y.toDouble(), x.toDouble())
        : Offset(x.toDouble(), y.toDouble()),
  );
}

/// Sample only the NV21 luminance plane. No second image conversion or
/// detector is needed to measure motion between OCR observations.
class IdFrameLuma {
  const IdFrameLuma(
    this.bytes,
    this.width,
    this.height,
    this.stride,
    this.rotation,
  );
  final Uint8List bytes;
  final int width, height, stride, rotation;

  int _pixel(double dx, double dy) {
    final x = dx.floor(), y = dy.floor();
    final (sx, sy) = switch (rotation) {
      90 => (y, height - 1 - x),
      180 => (width - 1 - x, height - 1 - y),
      270 => (width - 1 - y, x),
      _ => (x, y),
    };
    return bytes[sy.clamp(0, height - 1) * stride + sx.clamp(0, width - 1)];
  }

  /// Look for a consistent brightness step along each side of the guide.
  /// Use strips across the edge so slight tilt and rounded corners are OK.
  bool hasCardEdges(Rect guide) {
    var found = 0;
    for (var side = 0; side < 4; side++) {
      final vertical = side < 2;
      final extent = vertical ? guide.width : guide.height;
      final edge = [guide.left, guide.right, guide.top, guide.bottom][side];
      for (var offset = -4; offset <= 4; offset++) {
        final p = edge + offset * extent * 0.022;
        final delta = extent * 0.018;
        var lighter = 0, darker = 0;
        for (var i = 1; i <= 9; i++) {
          final t = 0.1 + i * 0.08;
          final q = vertical
              ? guide.top + t * guide.height
              : guide.left + t * guide.width;
          final contrast = vertical
              ? _pixel(p + delta, q) - _pixel(p - delta, q)
              : _pixel(q, p + delta) - _pixel(q, p - delta);
          if (contrast >= 16) lighter++;
          if (contrast <= -16) darker++;
        }
        if (lighter >= 7 || darker >= 7) {
          found++;
          break;
        }
      }
      if (found >= 3) return true;
    }
    return false;
  }

  Uint8List sample(Rect guide) {
    const columns = 24, rows = 14;
    final sample = Uint8List(columns * rows);
    for (var row = 0; row < rows; row++) {
      for (var col = 0; col < columns; col++) {
        sample[row * columns + col] = _pixel(
          guide.left + (col + 0.5) * guide.width / columns,
          guide.top + (row + 0.5) * guide.height / rows,
        );
      }
    }
    return sample;
  }
}

class IdFrameHold {
  static const duration = Duration(milliseconds: 300);
  String? _sideKey;
  Duration? _start, _lastSeen;
  Uint8List? _reference;
  Offset? _anchor;
  bool _missed = false;

  void miss() => _missed = true;

  void reset() {
    _sideKey = null;
    _start = _lastSeen = null;
    _reference = null;
    _anchor = null;
    _missed = false;
  }

  /// The anchor is the printed ID/card number or machine-readable line.
  /// Measure from the initial pose so slow drift also restarts the hold.
  double observe(
    String key,
    Offset anchor,
    Uint8List sample,
    Duration time, {
    bool clearRead = false,
  }) {
    if (key != _sideKey ||
        _lastSeen == null ||
        time - _lastSeen! > const Duration(milliseconds: 1600) ||
        (anchor - _anchor!).distance > 0.065 ||
        _moved(sample)) {
      _sideKey = key;
      _anchor = anchor;
      _reference = sample;
      _start = time;
    } else if (_missed) {
      _start = _start! + (time - _lastSeen!);
    }
    _missed = false;
    _lastSeen = time;
    final requiredMs = clearRead ? 150 : duration.inMilliseconds;
    return ((time - _start!).inMilliseconds / requiredMs).clamp(0.0, 1.0);
  }

  bool _moved(Uint8List current) {
    final before = _reference!;
    var change = 0;
    for (var i = 0; i < current.length; i++) {
      change += current[i] - before[i];
    }
    // Auto-exposure can brighten the whole image while the card is steady.
    final exposure = change / current.length;
    var motion = 0.0;
    for (var i = 0; i < current.length; i++) {
      motion += (current[i] - before[i] - exposure).abs();
    }
    return motion / current.length > 16;
  }
}
