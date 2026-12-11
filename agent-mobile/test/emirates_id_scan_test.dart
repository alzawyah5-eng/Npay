import 'package:flutter_test/flutter_test.dart';
import 'package:npay_agent/features/agent_workspace/presentation/emirates_id_scan.dart';

void main() {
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
}
