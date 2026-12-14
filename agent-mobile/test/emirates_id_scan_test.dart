import 'dart:ui' show Rect;
import 'package:flutter_test/flutter_test.dart';
import 'package:npay_agent/features/agent_workspace/presentation/emirates_id_scan.dart';

void main() {
  test('reads indented values immediately below stacked validity captions', () {
    // Positions proportional to the on-device OCR layout. Dates are examples.
    final layout = [
      (text: 'Issuing Date', box: const Rect.fromLTWH(10, 50, 59, 10)),
      (text: 'Expiry Date', box: const Rect.fromLTWH(10, 70, 59, 9)),
      (text: '24/09/2030', box: const Rect.fromLTWH(32, 78, 37, 9)),
      (text: '25/09/2020', box: const Rect.fromLTWH(32, 59, 37, 9)),
    ];
    expect(
      emiratesIdSuggestions(
        layout.map((l) => l.text).join('\n'),
        layout: layout,
      ),
      {'issueDate': '2020-09-25', 'expiryDate': '2030-09-24'},
    );
  });

  test('keeps a value blank when two captions are equally close', () {
    final layout = [
      (text: 'Issuing Date', box: const Rect.fromLTWH(10, 30, 35, 10)),
      (text: 'Expiry Date', box: const Rect.fromLTWH(42, 30, 35, 10)),
      (text: '25/09/2020', box: const Rect.fromLTWH(18, 41, 48, 10)),
    ];
    expect(
      emiratesIdSuggestions(
        layout.map((l) => l.text).join('\n'),
        layout: layout,
      ),
      isEmpty,
    );
  });
  test('fills three DD/MM/YYYY dates across gaps on bilingual card rows', () {
    final layout = [
      (text: 'Date of Birth', box: const Rect.fromLTWH(5, 0, 70, 10)),
      (text: '07/04/1991', box: const Rect.fromLTWH(144, 0, 70, 10)),
      (text: '18/02/2020', box: const Rect.fromLTWH(144, 35, 70, 10)),
      (text: 'تاريخ الإصدار', box: const Rect.fromLTWH(238, 35, 60, 10)),
      (text: 'Expiry Date', box: const Rect.fromLTWH(5, 70, 70, 10)),
      (text: '17/02/2030', box: const Rect.fromLTWH(144, 70, 70, 10)),
    ];
    expect(
      emiratesIdSuggestions(
        layout.map((l) => l.text).join('\n'),
        layout: layout,
      ),
      {
        'dateOfBirth': '1991-04-07',
        'issueDate': '2020-02-18',
        'expiryDate': '2030-02-17',
      },
    );
  });

  test('a faint photo date needs a matching read of the same card', () {
    final reads = IdScanReadings();
    const date = {'dateOfBirth': '1991-04-07'};
    reads.observe('A', {}, date.keys);
    expect(reads.finish('A', {}, faintDates: date), isEmpty);
    reads.observe('A', date, date.keys);
    expect(reads.finish('A', {}, faintDates: date), date);
    expect(
      reads.finish('A', {}, faintDates: {'dateOfBirth': '1991-04-01'}),
      isEmpty,
    );
    expect(reads.finish('B', {}, faintDates: date), isEmpty);
  });
  test('front capture survives name variations and a missing name', () {
    const id = '784199169803857';
    for (final caption in ['Name: Sam', 'Name: Sarn', 'ID Number']) {
      final text = '$caption\n$id';
      expect(idScanSignature('front', text, emiratesIdSuggestions(text)), id);
    }
    const back = 'Occupation\nCard Number: 123456789\n$id';
    expect(idScanSignature('front', back, emiratesIdSuggestions(back)), isNull);
    expect(idScanSignature('back', back, {}), 'card-123456789');
    expect(idScanSignature('back', '<<<<<<<<<<<<<<<<<<', {}), isNull);
  });

  test(
    'brief focus gaps preserve progress but never authorize capture alone',
    () {
      final reads = IdScanReadings();
      final start = DateTime.utc(2026);
      bool observe(String? id, int ms) => reads.observe(
        id,
        {},
        idDateFields.keys,
        observedAt: start.add(Duration(milliseconds: ms)),
      );
      expect(observe('cardA', 0), isFalse);
      expect(observe(null, 500), isFalse);
      expect(observe(null, 1000), isFalse);
      expect(observe('cardA', 1500), isTrue);
      expect(observe('cardB', 1900), isFalse);
      expect(observe('cardB', 6000), isFalse);
      expect(observe(null, 6400), isFalse);
      expect(observe(null, 6800), isFalse);
      expect(observe(null, 7200), isFalse);
      expect(observe('cardB', 7600), isFalse);
    },
  );
  test('recognizes printed captions, spaced dates and Arabic-Indic digits', () {
    expect(
      emiratesIdSuggestions('''
      D.O.B.: ٢٩ / ٠٢ / ٢٠٠٠
      Issuing Date: 2020 – 05 – 12
      Valid until: ۱۲.۰۵.۲۰۳۰
    '''),
      {
        'dateOfBirth': '2000-02-29',
        'issueDate': '2020-05-12',
        'expiryDate': '2030-05-12',
      },
    );
  });

  test('binds detached dates to the correct printed column', () {
    final lines = [
      (text: 'Issuing Date', box: const Rect.fromLTWH(10, 10, 80, 12)),
      (text: 'Expiry Date', box: const Rect.fromLTWH(150, 10, 80, 12)),
      (text: '25/06/2030', box: const Rect.fromLTWH(150, 25, 70, 12)),
      (text: '26/06/2020', box: const Rect.fromLTWH(10, 25, 70, 12)),
    ];
    expect(
      emiratesIdSuggestions(lines.map((l) => l.text).join('\n'), layout: lines),
      {'issueDate': '2020-06-26', 'expiryDate': '2030-06-25'},
    );
  });

  test('leaves conflicting and multiply labelled dates for review', () {
    expect(
      emiratesIdSuggestions('''
      Date of birth: 21/06/1990
      Date of birth: 27/06/1990
      Issuing date / Expiry date: 12/06/2020
    '''),
      isEmpty,
    );
  });

  test(
    'retains intermittent date readings and a clearly labelled photo date',
    () {
      final reads = IdScanReadings();
      const issue = {'issueDate': '2020-06-12'};
      const wanted = ['issueDate', 'expiryDate'];
      expect(reads.observe('cardA', issue, wanted), isFalse);
      expect(reads.observe('cardA', {}, wanted), isFalse);
      expect(reads.observe('cardA', issue, wanted), isFalse);
      for (var i = 0; i < 3; i++) {
        expect(reads.observe('cardA', {}, wanted), isFalse);
      }
      expect(reads.observe('cardA', {}, wanted), isTrue);
      expect(reads.finish('cardA', {'expiryDate': '2030-06-11'}), {
        ...issue,
        'expiryDate': '2030-06-11',
      });
    },
  );

  test(
    'waits for corroboration, drops conflicts and resets on a different card',
    () {
      final reads = IdScanReadings();
      const date = {'issueDate': '2020-06-12'};
      expect(reads.observe('A', date, date.keys), isFalse);
      expect(reads.observe('A', date, date.keys), isTrue);
      expect(reads.finish('A', {'issueDate': '2020-08-12'}), isEmpty);
      reads.observe('A', {'issueDate': '2020-08-12'}, date.keys);
      expect(reads.finish('A', date), isEmpty);
      expect(reads.finish('B', date), isEmpty);
      expect(reads.observe('B', {}, date.keys), isFalse);
      expect(reads.finish('B', {}), isEmpty);
    },
  );
  test('suggests labelled Emirates ID values and normalizes dates', () {
    final result = emiratesIdSuggestions('''
      Name: Abdul Test Customer
      Emirates ID: 784-1991-6980385-7
      Nationality: India
      Date of Birth: 07/04/1991
      Date of Issue: 18/02/2020
      Date of Expiry: 17/02/2030
    ''');

    expect(result['name'], 'Abdul Test Customer');
    expect(result['emiratesId'], '784199169803857');
    expect(result['nationality'], 'India');
    expect(result['dateOfBirth'], '1991-04-07');
    expect(result['issueDate'], '2020-02-18');
    expect(result['expiryDate'], '2030-02-17');
  });

  test(
    'prefers English values on bilingual cards and skips intervening labels',
    () {
      final result = emiratesIdSuggestions('''
      UNITED ARAB EMIRATES
      Name:
      Name (Arabic)
      Name (English)
      Rechel Example Person
      ID No.: 784 1991 6980385 7
      Nationality:
      Nationality (Arabic)
      Nationality (English)
      India
      Date of Birth
      07/04/1991
      Date of Issue: 18/02/2020
      Expiry Date
      17/02/2030
    ''');

      expect(result['name'], 'Rechel Example Person');
      expect(result['emiratesId'], '784199169803857');
      expect(result['nationality'], 'India');
      expect(result['dateOfBirth'], '1991-04-07');
      expect(result['issueDate'], '2020-02-18');
      expect(result['expiryDate'], '2030-02-17');
    },
  );

  test(
    'does not mistake card headings or Arabic-only values for the English name',
    () {
      final result = emiratesIdSuggestions('''
      United Arab Emirates
      Name (Arabic)
      ??? ??????
      Nationality (Arabic)
      ?????
      Emirates ID
    ''');

      expect(result, isEmpty);
    },
  );

  test('does not suggest invalid dates or malformed ID numbers', () {
    final result = emiratesIdSuggestions('''
      Name: Sample Person
      Emirates ID: 784-1991-6980
      Date of Birth: 31/02/1991
    ''');

    expect(result, {'name': 'Sample Person'});
  });

  test('leaves ambiguous unlabeled dates out of the suggestions', () {
    final result = emiratesIdSuggestions('''
      Name: Sample Person
      01/02/2020
      01/02/2030
    ''');
    expect(result.keys, {'name'});
  });

  test('does not assign a later field date to an earlier date label', () {
    final result = emiratesIdSuggestions('''
      Date of Birth
      Nationality
      India
      Date of Issue
      20/01/2026
      Date of Expiry
      19/01/2028
    ''');

    expect(result.containsKey('dateOfBirth'), isFalse);
    expect(result['issueDate'], '2026-01-20');
    expect(result['expiryDate'], '2028-01-19');
  });

  test('reads a date following its own repeated bilingual label only', () {
    final result = emiratesIdSuggestions('''
      Date of Birth
      Date of Birth
      20/01/1999
      Date of Issue
      20/01/2020
    ''');

    expect(result['dateOfBirth'], '1999-01-20');
    expect(result['issueDate'], '2020-01-20');
  });

  test(
    'leaves a birth date blank when it conflicts with the ID birth year',
    () {
      const text = '''
      Emirates ID: 784-1999-7358335-6
      Date of Birth: 20/01/2026
      Date of Expiry: 19/01/2028
    ''';
      final result = emiratesIdSuggestions(text);

      expect(result['emiratesId'], '784199973583356');
      expect(result.containsKey('dateOfBirth'), isFalse);
      expect(result['expiryDate'], '2028-01-19');
      expect(emiratesIdBirthYearConflict(text), isTrue);
    },
  );
}
