/// Converts on-device Emirates ID OCR text into cautious form suggestions.
/// The OCR text itself must never be logged, transmitted, or persisted.
Map<String, String> emiratesIdSuggestions(String text) {
  final lines = text
      .replaceAll('\r', '\n')
      .replaceAll('\uFF1A', ':')
      .replaceAll(RegExp('[\\u200E\\u200F\\u202A-\\u202E]'), '')
      .split('\n')
      .map((line) => line.trim())
      .where((line) => line.isNotEmpty)
      .toList();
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

  final datePattern = RegExp(
    r'\b(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})\b',
  );
  for (var i = 0; i < lines.length; i++) {
    final kind = _dateKind(lines[i]);
    if (kind == null) continue;
    var dateValue = datePattern.firstMatch(lines[i])?.group(0);
    if (dateValue == null && i + 1 < lines.length) {
      final nextLine = lines[i + 1];
      final nextKind = _dateKind(nextLine);
      // Only skip a repeated bilingual caption for this same field. Never
      // search across another field label: that can assign an issue/expiry
      // date to date of birth when OCR reading order differs from layout.
      if (nextKind == null && !_isLabel(nextLine)) {
        final dateOnly = RegExp(r'^\s*[\d\s./-]+\s*$').hasMatch(nextLine);
        if (dateOnly) dateValue = datePattern.firstMatch(nextLine)?.group(0);
      } else if (nextKind == kind && i + 2 < lines.length) {
        final valueLine = lines[i + 2];
        if (!_isLabel(valueLine) &&
            RegExp(r'^\s*[\d\s./-]+\s*$').hasMatch(valueLine)) {
          dateValue = datePattern.firstMatch(valueLine)?.group(0);
        }
      }
    }
    if (dateValue == null) continue;
    final iso = _toIsoDate(dateValue);
    if (iso != null) result.putIfAbsent(kind, () => iso);
  }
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
  final lines = text
      .replaceAll('\r', '\n')
      .replaceAll('\uFF1A', ':')
      .replaceAll(RegExp('[\\u200E\\u200F\\u202A-\\u202E]'), '')
      .split('\n')
      .map((line) => line.trim())
      .where((line) => line.isNotEmpty)
      .toList();
  final id = RegExp(
    r'(?:^|\D)(784[\s-]?\d{4}[\s-]?\d{7}[\s-]?\d)(?:$|\D)',
  ).firstMatch(lines.join(' '))?.group(1)?.replaceAll(RegExp(r'[\s-]'), '');
  if (id == null || id.length != 15) return false;

  final datePattern = RegExp(
    r'\b(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})\b',
  );
  for (var i = 0; i < lines.length; i++) {
    if (_dateKind(lines[i]) != 'dateOfBirth') continue;
    var candidate = datePattern.firstMatch(lines[i])?.group(0);
    if (candidate == null && i + 1 < lines.length && !_isLabel(lines[i + 1])) {
      candidate = datePattern.firstMatch(lines[i + 1])?.group(0);
    }
    final dob = candidate == null ? null : _toIsoDate(candidate);
    if (dob != null) return id.substring(3, 7) != dob.substring(0, 4);
  }
  return false;
}

bool _usableValue(String value, {bool requireLatin = false}) =>
    value.isNotEmpty &&
    !_isLabel(value) &&
    !_isCardHeading(value) &&
    (!requireLatin || RegExp(r'[A-Za-z]').hasMatch(value));

bool _isLabel(String value) {
  final normalized = value.trim().toLowerCase().replaceAll(':', '').trim();
  if (normalized.isEmpty) return true;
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

String? _dateKind(String line) {
  if (_hasLabel(line, ['date of birth', 'birth date', 'dob'])) {
    return 'dateOfBirth';
  }
  if (_hasLabel(line, ['date of issue', 'issue date', 'issued'])) {
    return 'issueDate';
  }
  if (_hasLabel(line, [
    'date of expiry',
    'expiry date',
    'expiration',
    'expires',
    'expiry',
  ])) {
    return 'expiryDate';
  }
  return null;
}

bool _containsDigits(String value) => RegExp(r'\d').hasMatch(value);

bool _hasLabel(String value, Iterable<String> labels) =>
    labels.any((label) => value.toLowerCase().contains(label));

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
