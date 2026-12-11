/// Converts on-device Emirates ID OCR text into cautious form suggestions.
/// The OCR text itself must never be logged, transmitted, or persisted.
Map<String, String> emiratesIdSuggestions(String text) {
  final normalized = text
      .replaceAll('\r', '\n')
      .replaceAll('\uFF1A', ':')
      .split('\n')
      .map((line) => line.trim())
      .where((line) => line.isNotEmpty)
      .toList();
  final result = <String, String>{};

  final joined = normalized.join(' ');
  final id = RegExp(
    r'(?:^|\D)(784[\s-]?\d{4}[\s-]?\d{7}[\s-]?\d)(?:$|\D)',
  ).firstMatch(joined)?.group(1)?.replaceAll(RegExp(r'[\s-]'), '');
  if (id != null) result['emiratesId'] = id;

  String? labelled(Iterable<String> labels) {
    for (var i = 0; i < normalized.length; i++) {
      final line = normalized[i];
      for (final label in labels) {
        final match = RegExp(
          '^${RegExp.escape(label)}\\s*:?\\s*(.*)\$',
          caseSensitive: false,
        ).firstMatch(line);
        if (match != null) {
          final value = match.group(1)!.trim();
          if (value.isNotEmpty && !_looksLikeLabel(value)) return value;
          if (i + 1 < normalized.length &&
              !_looksLikeLabel(normalized[i + 1])) {
            return normalized[i + 1];
          }
        }
      }
    }
    return null;
  }

  final name = labelled(['name', 'name (english)', 'full name']);
  if (name != null && name.length <= 160 && !_containsDigits(name)) {
    result['name'] = name;
  }

  final nationality = labelled(['nationality', 'nationality (english)']);
  if (nationality != null && nationality.length <= 80) {
    result['nationality'] = nationality;
  }

  final datePattern = RegExp(
    r'\b(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})\b',
  );
  for (var i = 0; i < normalized.length; i++) {
    final line = normalized[i];
    final value =
        datePattern.firstMatch(line)?.group(0) ??
        (i + 1 < normalized.length && _looksLikeLabel(line)
            ? datePattern.firstMatch(normalized[i + 1])?.group(0)
            : null);
    if (value == null) continue;
    final iso = _toIsoDate(value);
    if (iso == null) continue;
    if (_hasLabel(line, ['date of birth', 'birth', 'dob'])) {
      result.putIfAbsent('dateOfBirth', () => iso);
    } else if (_hasLabel(line, ['issue date', 'date of issue', 'issued'])) {
      result.putIfAbsent('issueDate', () => iso);
    } else if (_hasLabel(line, [
      'expiry date',
      'expiration',
      'expires',
      'expiry',
    ])) {
      result.putIfAbsent('expiryDate', () => iso);
    }
  }
  return result;
}

bool _looksLikeLabel(String value) {
  final normalized = value.trim().toLowerCase().replaceAll(':', '');
  return value.trim().endsWith(':') ||
      const {
        'name',
        'full name',
        'nationality',
        'date of birth',
        'dob',
        'date of issue',
        'issue date',
        'date of expiry',
        'expiry date',
        'emirates id',
        'id number',
      }.contains(normalized);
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
    // Emirates ID date fields use day/month/year in numeric dates.
    day = int.tryParse(parts[0]);
    month = int.tryParse(parts[1]);
    year = int.tryParse(parts[2]);
  }
  if (year == null || month == null || day == null) return null;
  if (year < 1900 || year > 2100) return null;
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
