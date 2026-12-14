import 'dart:async';
import 'dart:io';

import 'package:camera/camera.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';

import 'emirates_id_scan.dart';
import 'id_capture_frame.dart';

typedef ScannedSide = ({Uint8List image, Map<String, String> fields});

class LiveIdScanner extends StatefulWidget {
  const LiveIdScanner({super.key, required this.sides});
  final List<String> sides;

  @override
  State<LiveIdScanner> createState() => _LiveIdScannerState();
}

class _LiveIdScannerState extends State<LiveIdScanner>
    with WidgetsBindingObserver {
  final reader = TextRecognizer(script: TextRecognitionScript.latin);
  final captured = <String, ScannedSide>{};
  CameraController? camera;
  String get side => widget.sides[captured.length];
  final readings = IdScanReadings();
  final hold = IdFrameHold();
  final clock = Stopwatch()..start();
  Duration? lastRead;
  double? progress;
  bool processing = false, finished = false, initializing = true;
  String? failure;
  String hint = 'Fit all four corners of the card inside the frame.';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    open();
  }

  Future<void> open() async {
    try {
      final cameras = await availableCameras();
      if (!mounted || finished) return;
      final rear = cameras.firstWhere(
        (c) => c.lensDirection == CameraLensDirection.back,
      );
      final controller = CameraController(
        rear,
        ResolutionPreset.high,
        enableAudio: false,
        imageFormatGroup: ImageFormatGroup.nv21,
      );
      camera = controller;
      await controller.initialize();
      if (!mounted || finished) return;
      await controller.startImageStream(readFrame);
      if (mounted) setState(() {});
    } catch (_) {
      if (mounted) {
        setState(
          () => failure =
              'Camera unavailable. Allow camera access in Settings or return to registration.',
        );
      }
    } finally {
      initializing = false;
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused &&
        !initializing &&
        mounted &&
        !finished &&
        ModalRoute.of(context)?.isCurrent == true) {
      finished = true;
      Navigator.pop(context);
    }
  }

  ({
    String? signature,
    Map<String, String> fields,
    Map<String, String> faintDates,
  })
  readCard(List<TextLine> lines) {
    final layout = [
      for (final line in lines)
        if (line.confidence == null || line.confidence! >= 0.55)
          (text: line.text, box: line.boundingBox),
    ];
    final text = layout.map((l) => l.text).join('\n');
    final fields = emiratesIdSuggestions(text, layout: layout);
    final fullLayout = [
      for (final line in lines) (text: line.text, box: line.boundingBox),
    ];
    final raw = fullLayout.map((l) => l.text).join('\n');
    final allFields = layout.length == fullLayout.length
        ? fields
        : emiratesIdSuggestions(raw, layout: fullLayout);
    // Faint labels can still identify a side. Only a matching ID in both
    // preview and photo can supply the number through this fallback.
    final anchors = fields['emiratesId'] != null || side != 'front'
        ? fields
        : allFields;
    final signature = idScanSignature(side, raw, anchors);
    if (side == 'front' && signature != null) fields['emiratesId'] = signature;
    // Use the full layout to catch ambiguity hidden by the confidence filter.
    final faintDates = <String, String>{};
    for (final key in idDateFields.keys) {
      final value = allFields[key];
      if (fields[key] == value) continue;
      fields.remove(key);
      if (value != null) faintDates[key] = value;
    }
    return (signature: signature, fields: fields, faintDates: faintDates);
  }

  void showHint(String message, {double? held}) {
    if (mounted && !finished && (message != hint || progress != held)) {
      setState(() {
        hint = message;
        progress = held;
      });
    }
  }

  Future<void> readFrame(CameraImage frame) async {
    final controller = camera;
    final now = clock.elapsed;
    if (!mounted ||
        controller == null ||
        processing ||
        finished ||
        failure != null ||
        (lastRead != null && (now - lastRead!).inMilliseconds < 250)) {
      return;
    }
    processing = true;
    lastRead = now;
    try {
      final degrees = const {
        DeviceOrientation.portraitUp: 0,
        DeviceOrientation.landscapeLeft: 90,
        DeviceOrientation.portraitDown: 180,
        DeviceOrientation.landscapeRight: 270,
      }[controller.value.deviceOrientation]!;
      final rotation =
          (controller.description.sensorOrientation - degrees + 360) % 360;
      final size = Size(frame.width.toDouble(), frame.height.toDouble());
      final upright = rotation % 180 == 0 ? size : size.flipped;
      final portrait = degrees % 180 == 0;
      final aspect = controller.value.aspectRatio;
      final guide = idGuideInImage(upright, portrait ? 1 / aspect : aspect);
      final plane = frame.planes.single;
      final image = InputImage.fromBytes(
        bytes: plane.bytes,
        metadata: InputImageMetadata(
          size: size,
          rotation: InputImageRotationValue.fromRawValue(rotation)!,
          format: InputImageFormat.nv21,
          bytesPerRow: plane.bytesPerRow,
        ),
      );
      final result = await reader.processImage(image);
      if (!mounted || finished) return;
      final lines = result.blocks
          .expand((b) => b.lines)
          .where((l) => insideIdGuide(l.boundingBox, guide))
          .toList();
      final live = readCard(lines);
      final key = live.signature;
      final luma = IdFrameLuma(
        plane.bytes,
        frame.width,
        frame.height,
        plane.bytesPerRow,
        rotation,
      );
      if (key == null) {
        hold.miss();
        readings.observe(null, const {}, const []);
        showHint(
          luma.hasCardEdges(guide)
              ? 'Keep the $side in focus so the card number is readable.'
              : 'Center the $side of the card inside the frame.',
        );
        return;
      }
      final bounds = lines
          .map((l) => l.boundingBox)
          .reduce((a, b) => a.expandToInclude(b));
      if ((bounds.width < guide.width * 0.38 ||
              bounds.height < guide.height * 0.12) &&
          !luma.hasCardEdges(guide)) {
        hold.reset();
        readings.reset();
        showHint('Move closer so the card fills the frame.');
        return;
      }
      final identifier = key
          .replaceFirst(RegExp(r'^(?:card-|mrz-)'), '')
          .replaceAll('-', '');
      final anchorLine = lines
          .where(
            (l) => l.text
                .toUpperCase()
                .replaceAll(RegExp(r'[\s-]'), '')
                .contains(identifier),
          )
          .firstOrNull;
      final center = anchorLine?.boundingBox.center ?? bounds.center;
      final held = hold.observe(
        key,
        Offset(
          (center.dx - guide.left) / guide.width,
          (center.dy - guide.top) / guide.height,
        ),
        luma.sample(guide),
        now,
      );
      final wanted = idDateFields.keys.where(
        (key) => !captured.values.any((s) => s.fields.containsKey(key)),
      );
      final readable = readings.observe(key, {
        ...live.fields,
        ...live.faintDates,
      }, wanted);
      if (held < 1 || !readable) {
        showHint(
          held < 1
              ? 'Card detected. Hold still.'
              : 'Hold still while the dates are read.',
          held: held,
        );
        return;
      }

      showHint('Capturing the $side…', held: 1);
      await controller.stopImageStream();
      if (!mounted || finished) return;
      final shot = await controller.takePicture();
      final file = File(shot.path);
      try {
        if (!mounted || finished) return;
        final still = await reader.processImage(
          InputImage.fromFilePath(shot.path),
        );
        final photo = readCard(still.blocks.expand((b) => b.lines).toList());
        if (!mounted || finished) return;
        if (live.signature == photo.signature &&
            await file.length() <= 3 * 1024 * 1024) {
          final bytes = await file.readAsBytes();
          if (!mounted || finished) return;
          final fields = readings.finish(
            photo.signature,
            photo.fields,
            faintDates: photo.faintDates,
          );
          captured[side] = (image: bytes, fields: fields);
          if (captured.length == widget.sides.length) {
            finished = true;
            if (ModalRoute.of(context)?.isCurrent == true) {
              Navigator.pop(context, captured);
            }
            return;
          }
          showHint('Front scanned. Turn the card over inside the frame.');
        } else {
          if (mounted && !finished) {
            showHint('Keep all four corners in the frame for another scan.');
          }
        }
      } finally {
        if (await file.exists()) await file.delete();
      }
      readings.reset();
      hold.reset();
      if (mounted && !finished) await controller.startImageStream(readFrame);
    } catch (_) {
      if (mounted && !finished) {
        setState(
          () =>
              failure = 'Scanning stopped. Go back and open the scanner again.',
        );
      }
    } finally {
      processing = false;
      if (!mounted) await reader.close();
    }
  }

  @override
  void dispose() {
    finished = true;
    WidgetsBinding.instance.removeObserver(this);
    unawaited(camera?.dispose());
    if (!processing) unawaited(reader.close());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final controller = camera;
    final title = captured.length < widget.sides.length
        ? side
        : widget.sides.last;
    return Scaffold(
      appBar: AppBar(title: Text('Scan $title of Emirates ID')),
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: Center(
                child: controller?.value.isInitialized == true
                    ? CameraPreview(
                        controller!,
                        child: IgnorePointer(
                          child: CustomPaint(
                            painter: _CardGuidePainter(progress),
                          ),
                        ),
                      )
                    : failure == null
                    ? const CircularProgressIndicator()
                    : const Icon(Icons.no_photography_outlined),
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(20),
              child: Semantics(
                liveRegion: true,
                child: Text(failure ?? hint, textAlign: TextAlign.center),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _CardGuidePainter extends CustomPainter {
  const _CardGuidePainter(this.progress);
  final double? progress;

  @override
  void paint(Canvas canvas, Size size) {
    final guide = RRect.fromRectAndRadius(
      idCardGuide(size),
      const Radius.circular(12),
    );
    final outline = Path()..addRRect(guide);
    final mask = Path()
      ..fillType = PathFillType.evenOdd
      ..addRect(Offset.zero & size)
      ..addRRect(guide);
    canvas.drawPath(mask, Paint()..color = const Color(0x88000000));
    final stroke = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 3
      ..color = progress == null
          ? const Color(0xFFF6FAF8)
          : const Color(0xFFA9DFC6);
    canvas.drawPath(outline, stroke);
    final held = progress;
    if (held != null && held > 0) {
      final perimeter = outline.computeMetrics().first;
      canvas.drawPath(
        perimeter.extractPath(0, perimeter.length * held),
        stroke
          ..strokeWidth = 5
          ..strokeCap = StrokeCap.round
          ..color = const Color(0xFF46F3A8),
      );
    }
  }

  @override
  bool shouldRepaint(_CardGuidePainter oldDelegate) =>
      progress != oldDelegate.progress;
}
