import 'dart:ui' show Rect;

typedef IdTextLine = ({String text, Rect box});

const idDateFields = {
  'dateOfBirth': 'date of birth',
  'issueDate': 'issue date',
  'expiryDate': 'expiry date',
};

/// Stable printed identifiers for capture. A name can change between OCR
/// frames as letters come into focus, even while the card stays still.
String? idScanSignature(String side, String text, Map<String, String> fields) {
  final id = fields['emiratesId'];
  final mrz = RegExp(r'[A-Z0-9<]{12,}')
      .allMatches(text.replaceAll(' ', ''))
      .map((m) => m[0]!)
      .where((s) => s.contains('<') && RegExp('[A-Z0-9]{3}').hasMatch(s));
  final backLabel = RegExp(
    r'\b(?:occupation|employer|issuing place|card\s*(?:number|no\.?)\b)',
    caseSensitive: false,
  );
  if (side == 'front') {
    if (id == null || mrz.isNotEmpty || backLabel.hasMatch(text)) return null;
    final frontLabel = RegExp(
      r'\b(?:name|nationality|identity card|id\s*(?:number|no)|date of birth)\b',
      caseSensitive: false,
    );
    return fields['name'] != null ||
            frontLabel.hasMatch(text) ||
            idDateFields.keys.any(fields.containsKey)
        ? id
        : null;
  }
  final number = RegExp(
    r'\bcard\s*(?:number|no\.?)\s*:?\s*([A-Z0-9-]{6,})\b',
    caseSensitive: false,
  ).firstMatch(text)?[1];
  if (number != null && RegExp(r'\d').hasMatch(number)) {
    return 'card-${number.toUpperCase()}';
  }
  if (mrz.isNotEmpty) return 'mrz-${mrz.first}';
  return null;
}

/// Short-lived evidence for one side of one card.
class IdScanReadings {
  String? _signature;
  int _frames = 0;
  int _misses = 0;
  DateTime? _startedAt;
  DateTime? _lastSeenAt;
  final _votes = <String, Map<String, int>>{};

  void reset() {
    _signature = null;
    _frames = 0;
    _misses = 0;
    _startedAt = null;
    _lastSeenAt = null;
    _votes.clear();
  }

  bool observe(
    String? signature,
    Map<String, String> fields,
    Iterable<String> wantedDates, {
    DateTime? observedAt,
  }) {
    final now = observedAt ?? DateTime.now();
    if (_lastSeenAt != null &&
        now.difference(_lastSeenAt!) > const Duration(seconds: 3)) {
      reset();
    }
    if (signature == null) {
      if (++_misses >= 3) reset();
      return false;
    }
    if (signature != _signature) reset();
    _signature = signature;
    _startedAt ??= now;
    _lastSeenAt = now;
    _misses = 0;
    _frames++;
    for (final field in fields.entries) {
      final counts = _votes.putIfAbsent(field.key, () => {});
      counts.update(field.value, (count) => count + 1, ifAbsent: () => 1);
    }
    // Give small print several chances to come into focus. Cards with
    // unreadable or absent fields must still allow manual completion.
    return _frames >= 2 &&
        (_frames >= 7 ||
            now.difference(_startedAt!) >= const Duration(milliseconds: 1400) ||
            wantedDates.every((key) {
              final counts = _votes[key];
              return counts != null &&
                  counts.length == 1 &&
                  counts.values.single >= 2;
            }));
  }

  Map<String, String> finish(
    String? signature,
    Map<String, String> photo, {
    Map<String, String> faintDates = const {},
  }) {
    if (signature == null || signature != _signature) return {};
    final result = <String, String>{
      for (final entry in photo.entries)
        if (!idDateFields.containsKey(entry.key) &&
            (_votes[entry.key]?.containsKey(entry.value) ?? false))
          entry.key: entry.value,
    };
    for (final key in idDateFields.keys) {
      final counts = _votes[key] ?? {};
      final still = photo[key] ?? faintDates[key];
      if (counts.length > 1) continue;
      if (still != null &&
          (counts.containsKey(still) ||
              (counts.isEmpty && photo.containsKey(key)))) {
        result[key] = still;
      } else if (still == null &&
          counts.length == 1 &&
          counts.values.single >= 2) {
        result[key] = counts.keys.single;
      }
    }
    return result;
  }
}

/// Converts on-device Emirates ID OCR text into cautious form suggestions.
/// The OCR text itself must never be logged, transmitted, or persisted.
Map<String, String> emiratesIdSuggestions(
  String text, {
  List<IdTextLine>? layout,
}) {
  final lines = _normalizedLines(text);
  final result = <String, String>{};

  // Emirates ID is a 15 digit number beginning 784. Spaces and hyphens are
  // commonly inserted by OCR between its four printed groups.
  final joined = lines.join(' ');
  final id = RegExp(
    r'(?:^|\D)(784[\s-]?\d{4}[\s-]?\d{7}[\s-]?\d)(?:$|\D)',
  ).firstMatch(joined)?.group(1)?.replaceAll(RegExp(r'[\s-]'), '');
  if (id != null) result['emiratesId'] = id;

  String? valueAfter(Iterable<RegExp> labels, {bool requireLatin = false}) {
    for (final label in labels) {
      for (var i = 0; i < lines.length; i++) {
        final match = label.firstMatch(lines[i]);
        if (match == null) continue;
        final sameLine = match.group(1)?.trim() ?? '';
        if (_usableValue(sameLine, requireLatin: requireLatin)) return sameLine;
        // Bilingual cards often put Arabic labels between the caption and the
        // English value. Skip labels/headings and examine only a few nearby
        // lines so unrelated card text cannot be mistaken for a field value.
        for (var next = i + 1; next < lines.length && next <= i + 4; next++) {
          final candidate = lines[next].trim();
          if (_isLabel(candidate) || _isCardHeading(candidate)) continue;
          if (_usableValue(candidate, requireLatin: requireLatin)) {
            return candidate;
          }
        }
      }
    }
    return null;
  }

  final name = valueAfter([
    RegExp(
      r'^(?:full\s+name|english\s+name|name\s*(?:\(\s*english\s*\)|in\s+english))\s*:?\s*(.*)$',
      caseSensitive: false,
    ),
    RegExp(r'^name(?!\s*\()\s*:?\s*(.*)$', caseSensitive: false),
  ], requireLatin: true);
  if (name != null && name.length <= 160 && !_containsDigits(name)) {
    result['name'] = name;
  }

  final nationality = valueAfter([
    RegExp(
      r'^nationality(?:\s*\(\s*english\s*\)|\s+in\s+english)?\s*:?\s*(.*)$',
      caseSensitive: false,
    ),
  ], requireLatin: true);
  if (nationality != null && nationality.length <= 80) {
    result['nationality'] = nationality;
  }

  result.addAll(_dates(lines, layout));
  // Emirates ID's second group is the year of birth. Do not auto-fill a
  // birth date when OCR disagrees with that independent printed value.
  final suggestedId = result['emiratesId'];
  final suggestedDob = result['dateOfBirth'];
  if (suggestedId != null &&
      suggestedDob != null &&
      suggestedId.length == 15 &&
      suggestedId.substring(3, 7) != suggestedDob.substring(0, 4)) {
    result.remove('dateOfBirth');
  }
  return result;
}

bool emiratesIdBirthYearConflict(String text) {
  final lines = _normalizedLines(text);
  final id = emiratesIdSuggestions(text)['emiratesId'];
  final dob = _dates(lines, null)['dateOfBirth'];
  return id != null && dob != null && !dob.startsWith(id.substring(3, 7));
}

String _normalize(String text) => text
    .replaceAllMapped(
      RegExp('[٠-٩۰-۹]'),
      (m) => (m[0]!.codeUnitAt(0) % 16).toString(),
    )
    .replaceAll(RegExp('[\u200E\u200F\u202A-\u202E\u2066-\u2069]'), '')
    .replaceAll(RegExp('[‐‑‒–—−]'), '-')
    .replaceAll('／', '/')
    .replaceAll('：', ':')
    .trim();

List<String> _normalizedLines(String text) => text
    .split(RegExp(r'[\r\n]+'))
    .map(_normalize)
    .where((line) => line.isNotEmpty)
    .toList();

final _datePattern = RegExp(
  r'\b(?:\d{4}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{1,2}|\d{1,2}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{4})\b',
);

final _captions = {
  'dateOfBirth': RegExp(
    r'\b(?:date\s*of\s*birth|birth\s*date|d\.?\s*o\.?\s*b)\b|تاريخ\s*(?:الولادة|الميلاد)',
    caseSensitive: false,
  ),
  'issueDate': RegExp(
    r'\b(?:date\s*of\s*(?:issue|issuance)|(?:issu(?:e|ing|ance)|issued)\s*date|issued(?:\s*on)?)\b|تاريخ\s*ال[إا]صدار',
    caseSensitive: false,
  ),
  'expiryDate': RegExp(
    r'\b(?:date\s*of\s*(?:expiry|expiration)|expiry(?:\s*date)?|expiration(?:\s*date)?|expires|valid\s*(?:until|thru|through))\b|تاريخ\s*(?:الانتهاء|انتهاء)',
    caseSensitive: false,
  ),
};

Set<String> _kinds(String text) => {
  for (final entry in _captions.entries)
    if (entry.value.hasMatch(text)) entry.key,
};

Map<String, String> _dates(List<String> lines, List<IdTextLine>? layout) {
  final candidates = <String, Set<String>>{};
  void record(String kind, String text) {
    final matches = _datePattern.allMatches(text).toList();
    if (matches.length != 1) return;
    final iso = _toIsoDate(matches.single[0]!.replaceAll(RegExp(r'\s'), ''));
    if (iso != null) candidates.putIfAbsent(kind, () => {}).add(iso);
  }

  for (var i = 0; i < lines.length; i++) {
    final kinds = _kinds(lines[i]);
    if (kinds.length != 1) continue;
    if (_datePattern.hasMatch(lines[i])) {
      record(kinds.single, lines[i]);
    } else if (layout == null &&
        i + 1 < lines.length &&
        _dateOnly(lines[i + 1])) {
      record(kinds.single, lines[i + 1]);
    }
  }

  // ML Kit can return both column captions before either printed value.
  // Bind each detached date to a clearly closest aligned caption.
  if (layout != null) {
    final positioned = [
      for (final line in layout) (text: _normalize(line.text), box: line.box),
    ];
    for (final value in positioned.where((line) => _dateOnly(line.text))) {
      final owners = <String, double>{};
      for (final label in positioned) {
        if (_datePattern.hasMatch(label.text)) continue;
        final distance = _captionDistance(label.box, value.box);
        if (distance == null) continue;
        for (final kind in _kinds(label.text)) {
          if (distance < (owners[kind] ?? double.infinity)) {
            owners[kind] = distance;
          }
        }
      }
      final ranked = owners.entries.toList()
        ..sort((a, b) => a.value.compareTo(b.value));
      // A date directly under its caption can also overlap the previous
      // row's caption. Require a clear winner in units of printed line height.
      if (ranked.isNotEmpty &&
          (ranked.length == 1 || ranked[1].value - ranked[0].value > 0.5)) {
        record(ranked.first.key, value.text);
      }
    }
  }
  return {
    for (final entry in candidates.entries)
      if (entry.value.length == 1) entry.key: entry.value.single,
  };
}

bool _dateOnly(String text) =>
    RegExp(r'^[:\s\d/.-]+$').hasMatch(text) && _datePattern.hasMatch(text);

double? _captionDistance(Rect label, Rect value) {
  final h = label.height;
  if (label.isEmpty || value.isEmpty) return null;
  // English and Arabic captions can sit on opposite sides of a date.
  // Use line height as the distance unit so this also works on the still.
  final gap = value.center.dx >= label.center.dx
      ? value.left - label.right
      : label.left - value.right;
  if ((value.center.dy - label.center.dy).abs() <= h * 0.55 &&
      gap >= -h * 0.25 &&
      gap <= h * 9) {
    return (gap / h).clamp(0, 9).toDouble() +
        (value.center.dy - label.center.dy).abs() / h;
  }
  final below = value.top - label.bottom;
  final overlap = label
      .intersect(
        Rect.fromLTRB(value.left, label.top, value.right, label.bottom),
      )
      .width;
  if (below >= -h * 0.25 &&
      below <= h * 2.5 &&
      (overlap >=
              (label.width < value.width ? label.width : value.width) * 0.55 ||
          (value.left - label.left).abs() <= h)) {
    return (below / h).abs();
  }
  return null;
}

bool _usableValue(String value, {bool requireLatin = false}) =>
    value.isNotEmpty &&
    !_isLabel(value) &&
    !_isCardHeading(value) &&
    (!requireLatin || RegExp(r'[A-Za-z]').hasMatch(value));

bool _isLabel(String value) {
  final normalized = value.trim().toLowerCase().replaceAll(':', '').trim();
  if (normalized.isEmpty || _kinds(normalized).isNotEmpty) return true;
  if (RegExp(
    r'^\(?(?:arabic|english|french|farsi|urdu)\)?$',
    caseSensitive: false,
  ).hasMatch(normalized)) {
    return true;
  }
  return RegExp(
    r'^(?:name|full name|english name|name \(.*\)|name in .*|nationality(?: \(.*\)| in .*)?|date of birth|birth date|dob|date of issue|issue date|issued|date of expiry|expiry date|expiration date|expires|emirates id|id no\.?|id number|identity card)$',
    caseSensitive: false,
  ).hasMatch(normalized);
}

bool _isCardHeading(String value) => RegExp(
  r'^(?:identity card|federal authority.*|identity number)$',
  caseSensitive: false,
).hasMatch(value.trim());

bool _containsDigits(String value) => RegExp(r'\d').hasMatch(value);

String? _toIsoDate(String value) {
  final parts = value.split(RegExp(r'[-/.]'));
  if (parts.length != 3) return null;
  int? year, month, day;
  if (parts[0].length == 4) {
    year = int.tryParse(parts[0]);
    month = int.tryParse(parts[1]);
    day = int.tryParse(parts[2]);
  } else {
    // Emirates ID dates in numeric form follow day/month/year.
    day = int.tryParse(parts[0]);
    month = int.tryParse(parts[1]);
    year = int.tryParse(parts[2]);
  }
  if (year == null ||
      month == null ||
      day == null ||
      year < 1900 ||
      year > 2100) {
    return null;
  }
  final date = DateTime.tryParse(
    '${year.toString().padLeft(4, '0')}-${month.toString().padLeft(2, '0')}-${day.toString().padLeft(2, '0')}',
  );
  if (date == null ||
      date.year != year ||
      date.month != month ||
      date.day != day) {
    return null;
  }
  return '${date.year.toString().padLeft(4, '0')}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';
}
