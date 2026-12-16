import '../../../shared/npay_icon.dart';
import '../../../shared/npay_glyph.dart';
import 'dart:convert';
import 'package:cupertino_ui/cupertino_ui.dart'
    show CupertinoSlidingSegmentedControl;
import 'package:flutter/foundation.dart'
    show defaultTargetPlatform, kIsWeb, TargetPlatform;
import 'package:file_selector/file_selector.dart';
import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_loader.dart';
import '../../../shared/date_wheel_picker.dart';
import '../../accounts/bloc/session_bloc.dart' show errorText;
import '../data/agent_workspace_repository.dart';
import 'emirates_id_scan.dart';
import 'live_id_scanner.dart';
import 'workspace_widgets.dart';

String? normalizeMobileNumber(String input) {
  final value = input.trim().replaceAll(RegExp(r'[\s()-]'), '');
  if (RegExp(r'^05\d{8}$').hasMatch(value)) return '+971${value.substring(1)}';
  if (RegExp(r'^5\d{8}$').hasMatch(value)) return '+971$value';
  if (RegExp(r'^00971[1-9]\d{8}$').hasMatch(value)) {
    return '+${value.substring(2)}';
  }
  if (RegExp(r'^971[1-9]\d{8}$').hasMatch(value)) return '+$value';
  if (RegExp(r'^\+[1-9]\d{7,14}$').hasMatch(value)) return value;
  return null;
}

String? _countryCode(String input) {
  final value = input.trim().toUpperCase();
  if (RegExp(r'^[A-Z]{2}$').hasMatch(value)) return value;
  const names = <String, String>{
    'UNITED ARAB EMIRATES': 'AE',
    'UAE': 'AE',
    'INDIA': 'IN',
    'INDIAN': 'IN',
    'PAKISTAN': 'PK',
    'PAKISTANI': 'PK',
    'BANGLADESH': 'BD',
    'BANGLADESHI': 'BD',
    'PHILIPPINES': 'PH',
    'FILIPINO': 'PH',
    'SRI LANKA': 'LK',
    'SRI LANKAN': 'LK',
    'NEPAL': 'NP',
    'NEPALESE': 'NP',
    'EGYPT': 'EG',
    'UNITED KINGDOM': 'GB',
    'UK': 'GB',
    'UNITED STATES': 'US',
    'USA': 'US',
    'CANADA': 'CA',
    'JORDAN': 'JO',
    'LEBANON': 'LB',
    'SYRIA': 'SY',
    'IRAQ': 'IQ',
    'AFGHANISTAN': 'AF',
    'NIGERIA': 'NG',
    'KENYA': 'KE',
    'ETHIOPIA': 'ET',
    'IRAN': 'IR',
    'YEMEN': 'YE',
    'SAUDI ARABIA': 'SA',
    'OMAN': 'OM',
    'QATAR': 'QA',
    'KUWAIT': 'KW',
    'BAHRAIN': 'BH',
    'INDONESIA': 'ID',
    'CHINA': 'CN',
    'RUSSIA': 'RU',
    'FRANCE': 'FR',
    'GERMANY': 'DE',
    'ITALY': 'IT',
    'SPAIN': 'ES',
    'AUSTRALIA': 'AU',
    'NEW ZEALAND': 'NZ',
    'TURKEY': 'TR',
    'TÜRKIYE': 'TR',
  };
  return names[value];
}

class CustomerRegistration extends StatefulWidget {
  const CustomerRegistration(
    this.repo, {
    super.key,
    this.revision,
    this.revisionData,
    this.datePicker,
    this.onSubmitted,
  });
  final AgentWorkspaceRepository repo;
  final VoidCallback? onSubmitted;
  final String? revision;
  final WorkspaceRow? revisionData;
  final Future<DateTime?> Function(BuildContext, DateTime, DateTime, DateTime)?
  datePicker;
  @override
  State<CustomerRegistration> createState() => _RegistrationState();
}

class _RegistrationState extends State<CustomerRegistration> {
  static const fields = <String, String>{
    'name': 'Legal name as shown on Emirates ID',
    'phone': 'Customer mobile number (+country code...)',
    'emiratesId': 'Emirates ID number',
    'nationality': 'Nationality (ISO 3166-1 alpha-2)',
    'residence': 'Country of residence (ISO 3166-1 alpha-2)',
    'dateOfBirth': 'Date of birth (YYYY-MM-DD)',
    'issueDate': 'ID issue date (YYYY-MM-DD)',
    'expiryDate': 'ID expiry date (YYYY-MM-DD)',
    'address': 'Residential address',
    'occupation': 'Occupation',
  };
  final values = <String, String>{for (final k in fields.keys) k: ''};
  final controllers = <String, TextEditingController>{};
  final docs = <String, String>{};
  bool get supportsLiveScan =>
      !kIsWeb && defaultTargetPlatform == TargetPlatform.android;
  late final String requestId = widget.repo.api.key();
  int step = 0;
  String reviewSide = 'front';
  bool consent = false, codeSent = false, phoneVerified = false, busy = false;
  bool configurationLoaded = false,
      onboardingEnabled = false,
      synthetic = false;
  bool phoneVerificationRequired = false;
  String phoneCode = '', error = '', smsInfo = '';
  String? caseId, smsMessageId;
  String scanMessage = '';
  final Set<String> scanSuggestedKeys = <String>{};
  final scanFieldsBySide = <String, Map<String, String>>{};
  final Set<String> correctionFields = <String>{};
  final Set<String> correctionDocumentSides = <String>{};
  final Map<String, String> correctionReasons = <String, String>{};

  DateTime? _isoDate(String key) {
    final value = values[key]!.trim();
    if (!RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(value)) return null;
    final parsed = DateTime.tryParse(value);
    return parsed != null && parsed.toIso8601String().substring(0, 10) == value
        ? parsed
        : null;
  }

  String? _dateIssue() {
    final dob = _isoDate('dateOfBirth');
    final issued = _isoDate('issueDate');
    final expiry = _isoDate('expiryDate');
    if (dob == null || issued == null || expiry == null) {
      return 'Enter valid dates using YYYY-MM-DD, or select each date from the calendar.';
    }
    final today = DateUtils.dateOnly(DateTime.now());
    if (dob.isBefore(DateTime(1900)) || !dob.isBefore(issued)) {
      return 'Date of birth must be before the ID issue date.';
    }
    if (issued.isAfter(today) || !issued.isBefore(expiry)) {
      return 'ID issue date must be today or earlier and before the expiry date.';
    }
    if (expiry.isBefore(today)) {
      return 'Emirates ID has expired. Check the expiry date.';
    }
    return null;
  }

  String? _identityIssue() {
    if (values['name']!.trim().isEmpty) {
      return 'Enter the customer’s legal name.';
    }
    if (values['name']!.trim().length > 160) {
      return 'The legal name must be 160 characters or fewer.';
    }
    if (!RegExp(
      r'^784\d{12}$',
    ).hasMatch(values['emiratesId']!.replaceAll(RegExp(r'[ -]'), ''))) {
      return 'Enter the 15-digit Emirates ID number starting with 784.';
    }
    if (_countryCode(values['nationality']!) == null) {
      return 'Use a 2-letter nationality code (for example, IN for India).';
    }
    return _dateIssue();
  }

  String? _profileIssue() {
    final identityIssue = _identityIssue();
    if (identityIssue != null) return identityIssue;
    if (normalizeMobileNumber(values['phone']!) == null) {
      return 'Enter a valid international mobile number, such as +971501234567.';
    }
    if (_countryCode(values['residence']!) == null) {
      return 'Use a 2-letter residence code (for example, AE for the UAE).';
    }
    if (values['address']!.trim().isEmpty) {
      return 'Enter the residential address.';
    }
    if (values['address']!.trim().length > 500) {
      return 'The residential address must be 500 characters or fewer.';
    }
    if (values['occupation']!.trim().isEmpty) {
      return 'Enter the customer’s occupation.';
    }
    if (values['occupation']!.trim().length > 120) {
      return 'The occupation must be 120 characters or fewer.';
    }
    return null;
  }

  String? _stepIssue() {
    if (step == 0) {
      return consent ? null : 'Record the customer’s consent to continue.';
    }
    if (step == 1) {
      return normalizeMobileNumber(values['phone']!) == null
          ? 'Enter a valid customer mobile number, such as +971501234567.'
          : null;
    }
    if (phoneVerificationRequired && step == 2) {
      return phoneVerified
          ? null
          : 'Verify the customer’s mobile number first.';
    }
    if (step == identityStep) return _identityIssue();
    if (step == addressStep) {
      if (_countryCode(values['residence']!) == null) {
        return 'Use a 2-letter residence code (for example, AE for the UAE).';
      }
      if (values['address']!.trim().isEmpty) {
        return 'Enter the residential address.';
      }
      if (values['address']!.trim().length > 500) {
        return 'The residential address must be 500 characters or fewer.';
      }
      if (values['occupation']!.trim().isEmpty) {
        return 'Enter the customer’s occupation.';
      }
      if (values['occupation']!.trim().length > 120) {
        return 'The occupation must be 120 characters or fewer.';
      }
      return null;
    }
    if (step == frontStep && !docs.containsKey('front')) {
      return 'Attach the front of the Emirates ID.';
    }
    if (step == backStep && !docs.containsKey('back')) {
      return 'Attach the back of the Emirates ID.';
    }
    if (step == reviewStep) {
      if (!consent) return 'Record the customer’s consent before submitting.';
      if (phoneVerificationRequired && !phoneVerified) {
        return 'Verify the customer’s mobile number before submitting.';
      }
      if (_profileIssue() != null) return _profileIssue();
      if (!docs.containsKey('front') || !docs.containsKey('back')) {
        return 'Attach both sides of the Emirates ID.';
      }
    }
    return null;
  }

  void _continue() {
    final issue = _stepIssue();
    if (issue != null) {
      setState(() => error = issue);
      return;
    }
    setState(() {
      error = '';
      if (step == 1) values['phone'] = normalizeMobileNumber(values['phone']!)!;
      if (step == identityStep) {
        values['nationality'] = _countryCode(values['nationality']!)!;
      }
      if (step == addressStep) {
        values['residence'] = _countryCode(values['residence']!)!;
      }
      step++;
    });
  }

  Future<void> _pickDate(String key) async {
    final now = DateUtils.dateOnly(DateTime.now());
    final dob = _isoDate('dateOfBirth');
    final issued = _isoDate('issueDate');
    final first = key == 'dateOfBirth'
        ? DateTime(1900)
        : key == 'issueDate'
        ? (dob?.add(const Duration(days: 1)) ?? DateTime(1900))
        : (issued?.add(const Duration(days: 1)) ?? now);
    final last = key == 'expiryDate' ? DateTime(2100, 12, 31) : now;
    final initial =
        _isoDate(key) ??
        (key == 'expiryDate' ? now.add(const Duration(days: 365)) : now);
    final boundedInitial = initial.isBefore(first)
        ? first
        : initial.isAfter(last)
        ? last
        : initial;
    final boundedLast = last.isBefore(first) ? first : last;
    final picked = widget.datePicker == null
        ? await showNpayDateWheel(
            context,
            title: fields[key]!.split(' (').first,
            initialDate: boundedInitial,
            firstDate: first,
            lastDate: boundedLast,
            cancelLabel: tr(context, 'Cancel', 'إلغاء'),
            doneLabel: tr(context, 'Done', 'تم'),
          )
        : await widget.datePicker!(context, boundedInitial, first, boundedLast);
    if (picked == null || !mounted) return;
    final date =
        '${picked.year.toString().padLeft(4, '0')}-${picked.month.toString().padLeft(2, '0')}-${picked.day.toString().padLeft(2, '0')}';
    setState(() {
      values[key] = date;
      scanSuggestedKeys.remove(key);
      controllers[key]!.text = date;
      error = '';
    });
  }

  int get identityStep => phoneVerificationRequired ? 3 : 2;
  int get addressStep => identityStep + 1;
  int get frontStep => identityStep + 2;
  int get backStep => identityStep + 3;
  int get reviewStep => identityStep + 4;

  @override
  void initState() {
    super.initState();
    for (final e in fields.entries) {
      controllers[e.key] = TextEditingController(text: values[e.key]);
    }
    if (widget.revisionData != null) _applyRevision(widget.revisionData!);
    loadConfiguration();
  }

  void _applyRevision(WorkspaceRow data) {
    final profile = data['profile'];
    final documents = data['documents'];
    final correctionItems = data['corrections'];
    final fullRevision = data['fullRevision'] == true;
    if (fullRevision) {
      correctionFields.addAll(fields.keys);
      correctionDocumentSides.addAll(['front', 'back']);
    }
    if (profile is Map) {
      for (final key in fields.keys) {
        final value = profile[key];
        if (value is String) {
          values[key] = value;
          controllers[key]?.text = value;
        }
      }
    }
    if (documents is Map) {
      for (final side in ['front', 'back']) {
        final item = documents[side];
        if (item is Map && item['image'] is String) {
          docs[side] = item['image'] as String;
        }
      }
    }
    if (correctionItems is List) {
      for (final item in correctionItems.whereType<Map>()) {
        if (item['type'] == 'PROFILE_FIELD' && item['key'] is String) {
          correctionFields.add(item['key'] as String);
        }
        if (item['type'] == 'DOCUMENT_SIDE' && item['key'] is String) {
          correctionDocumentSides.add(item['key'] as String);
        }
        if (item['type'] is String &&
            item['key'] is String &&
            item['reason'] is String) {
          correctionReasons['${item['type']}:${item['key']}'] =
              item['reason'] as String;
        }
      }
    }
  }

  Future<void> loadConfiguration() async {
    if (configurationLoaded) {
      setState(() {
        configurationLoaded = false;
        error = '';
      });
    }
    try {
      final config = await widget.repo.customerOnboardingConfig();
      if (!mounted) return;
      setState(() {
        onboardingEnabled = config['enabled'] == true;
        synthetic = config['synthetic'] == true;
        phoneVerificationRequired = config['phoneVerificationRequired'] == true;
        configurationLoaded = true;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        error = errorText(e);
        configurationLoaded = true;
      });
    }
  }

  @override
  void dispose() {
    for (final c in controllers.values) {
      c.clear();
      c.dispose();
    }
    values.clear();
    docs.clear();
    super.dispose();
  }

  Future<void> sendCode() async {
    if (busy || !phoneVerificationRequired) return;
    final phone = normalizeMobileNumber(values['phone']!);
    if (phone == null) {
      setState(
        () => error =
            'Enter a valid mobile number, such as +14155552671 or 05XXXXXXXX.',
      );
      return;
    }
    setState(() {
      busy = true;
      error = '';
      values['phone'] = phone;
    });
    try {
      final result = await widget.repo.sendCustomerPhoneCode(requestId, phone);
      if (mounted) {
        setState(() {
          codeSent = true;
          smsMessageId = result['messageId']?.toString();
          smsInfo = _smsStatusMessage(
            result['status']?.toString() ?? 'accepted',
            result['errorCode'],
          );
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = errorText(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  String _smsStatusMessage(String status, dynamic errorCode) {
    final reference = smsMessageId == null ? '' : ' · Ref $smsMessageId';
    final code = errorCode == null ? '' : ' · Twilio error $errorCode';
    switch (status) {
      case 'delivered':
        return 'Twilio reports delivery to the carrier$reference.';
      case 'undelivered':
      case 'failed':
        return 'Twilio could not deliver this message$code$reference. Check the registered UAE sender ID in Twilio.';
      case 'sent':
        return 'Twilio handed the SMS to the carrier; delivery is not yet confirmed$reference.';
      default:
        return 'Twilio accepted the SMS; carrier delivery is not yet confirmed ($status)$reference.';
    }
  }

  Future<void> refreshSmsStatus() async {
    if (busy || smsMessageId == null) return;
    setState(() {
      busy = true;
      error = '';
    });
    try {
      final result = await widget.repo.customerPhoneCodeStatus(requestId);
      if (mounted) {
        setState(
          () => smsInfo = _smsStatusMessage(
            result['status']?.toString() ?? 'unknown',
            result['errorCode'],
          ),
        );
      }
    } catch (e) {
      if (mounted) setState(() => error = errorText(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> verifyCode() async {
    if (busy || !phoneVerificationRequired) return;
    final phone = normalizeMobileNumber(values['phone']!);
    if (phone == null) {
      setState(
        () => error =
            'Enter a valid mobile number, such as +14155552671 or 05XXXXXXXX.',
      );
      return;
    }
    setState(() {
      busy = true;
      error = '';
      values['phone'] = phone;
    });
    try {
      await widget.repo.verifyCustomerPhoneCode(
        requestId,
        phone,
        phoneCode.trim(),
      );
      if (mounted) {
        setState(() {
          phoneVerified = true;
          step++;
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = errorText(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> chooseDocument(String side) async {
    try {
      final file = await openFile(
        acceptedTypeGroups: [
          const XTypeGroup(
            label: 'Identity document image',
            extensions: ['jpg', 'jpeg', 'png'],
          ),
        ],
      );
      if (file == null) return;
      await _saveDocument(side, await file.readAsBytes());
    } catch (e) {
      setState(() => error = errorText(e));
    }
  }

  Future<void> _saveDocument(String side, List<int> bytes) async {
    if (bytes.isEmpty || bytes.length > 3 * 1024 * 1024) {
      setState(() => error = 'Choose a clear JPG or PNG image up to 3 MB.');
      return;
    }
    final png =
        bytes.length >= 8 &&
        bytes.take(8).toList().toString() ==
            '[137, 80, 78, 71, 13, 10, 26, 10]';
    final jpeg =
        bytes.length >= 3 &&
        bytes[0] == 0xff &&
        bytes[1] == 0xd8 &&
        bytes[2] == 0xff;
    if (!png && !jpeg) {
      setState(
        () => error = 'The selected file is not a valid JPG or PNG image.',
      );
      return;
    }
    if (!mounted) return;
    setState(() {
      docs[side] = base64Encode(bytes);
      error = '';
    });
  }

  Future<void> scanEmiratesId({String? onlySide}) async {
    if (busy || !supportsLiveScan) return;
    final sides = [
      for (final side in ['front', 'back'])
        if ((onlySide == null || onlySide == side) &&
            (widget.revision == null || correctionDocumentSides.contains(side)))
          side,
    ];
    if (sides.isEmpty) return;
    setState(() {
      busy = true;
      error = '';
    });
    try {
      final scanned = await Navigator.push<Map<String, ScannedSide>>(
        context,
        MaterialPageRoute(builder: (_) => LiveIdScanner(sides: sides)),
      );
      if (!mounted || scanned == null) return;
      final enteredId = values['emiratesId']!.replaceAll(RegExp(r'[ -]'), '');
      final observedIds = scanned.values
          .map((s) => s.fields['emiratesId'])
          .whereType<String>()
          .toSet();
      if (observedIds.length > 1 ||
          (enteredId.isNotEmpty &&
              observedIds.isNotEmpty &&
              !observedIds.contains(enteredId))) {
        setState(
          () => error =
              'The scanned ID number differs from the application. Check the card and ID number before continuing.',
        );
        return;
      }
      final suggestions = <String, Set<String>>{};
      for (final entry in scanned.entries) {
        docs[entry.key] = base64Encode(entry.value.image);
        scanFieldsBySide[entry.key] = entry.value.fields;
      }
      for (final fields in scanFieldsBySide.values) {
        for (final field in fields.entries) {
          suggestions.putIfAbsent(field.key, () => {}).add(field.value);
        }
      }
      // A replacement image invalidates suggestions from the previous scan.
      // Preserve fields the agent edited or that compliance locked.
      for (final key in scanSuggestedKeys.toList()) {
        if (widget.revision != null && !correctionFields.contains(key)) {
          continue;
        }
        values[key] = '';
        controllers[key]?.clear();
        scanSuggestedKeys.remove(key);
      }
      var count = 0;
      final id = values['emiratesId']!.replaceAll(RegExp(r'[ -]'), '');
      final scannedIds = suggestions['emiratesId'];
      final expectedId = id.isNotEmpty
          ? id
          : scannedIds?.length == 1
          ? scannedIds!.single
          : '';
      for (final entry in suggestions.entries) {
        if (entry.value.length != 1 ||
            values[entry.key]!.isNotEmpty ||
            (widget.revision != null &&
                !correctionFields.contains(entry.key))) {
          continue;
        }
        final value = entry.value.single;
        if (entry.key == 'dateOfBirth' &&
            expectedId.length == 15 &&
            !value.startsWith(expectedId.substring(3, 7))) {
          continue;
        }
        final normalized = entry.key == 'nationality'
            ? _countryCode(value)
            : value;
        if (normalized == null) continue;
        values[entry.key] = normalized;
        controllers[entry.key]?.text = normalized;
        scanSuggestedKeys.add(entry.key);
        count++;
      }
      final missingDates = idDateFields.entries
          .where(
            (field) =>
                values[field.key]!.isEmpty &&
                (widget.revision == null ||
                    correctionFields.contains(field.key)),
          )
          .map((field) => field.value)
          .join(', ');
      scanMessage = missingDates.isEmpty
          ? 'Scan complete. $count fields filled. Check the details against the card.'
          : 'Scan complete. $count fields filled. Rescan or enter the missing dates from the card: $missingDates.';
    } catch (_) {
      if (mounted) {
        setState(
          () =>
              error = 'Could not read the ID. Open the scanner and try again.',
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  void viewDocument(String side) {
    final encoded = docs[side];
    if (encoded == null) return;
    showDialog<void>(
      context: context,
      builder: (context) => Dialog(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              title: Text(
                side == 'front'
                    ? 'Front of Emirates ID'
                    : 'Back of Emirates ID',
              ),
              trailing: IconButton(
                onPressed: () => Navigator.pop(context),
                icon: const Icon(Icons.close),
              ),
            ),
            Flexible(
              child: InteractiveViewer(
                child: Image.memory(base64Decode(encoded), fit: BoxFit.contain),
              ),
            ),
            const SizedBox(height: 12),
          ],
        ),
      ),
    );
  }

  Future<void> submit() async {
    if (busy) return;
    final issue = _stepIssue();
    if (issue != null) {
      setState(() => error = issue);
      return;
    }
    final phone = normalizeMobileNumber(values['phone']!);
    if (phone == null) {
      setState(
        () => error =
            'Enter a valid mobile number, such as +14155552671 or 05XXXXXXXX.',
      );
      return;
    }
    setState(() {
      busy = true;
      error = '';
      values['phone'] = phone;
      values['emiratesId'] = values['emiratesId']!.replaceAll(
        RegExp(r'[ -]'),
        '',
      );
      values['nationality'] = _countryCode(values['nationality']!)!;
      values['residence'] = _countryCode(values['residence']!)!;
    });
    try {
      final id = await widget.repo.registerCustomer(
        requestId,
        Map<String, String>.from(values),
        docs['front']!,
        docs['back']!,
        widget.revision,
      );
      if (mounted) {
        setState(() => caseId = id);
        widget.onSubmitted?.call();
      }
    } catch (e) {
      if (mounted) setState(() => error = errorText(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext c) {
    final titles = [
      'Customer consent',
      'Customer phone',
      if (phoneVerificationRequired) 'Verify phone',
      'Emirates ID details',
      'Address & occupation',
      'Front of ID',
      'Back of ID',
      'Review application',
    ];
    final customerPhone =
        normalizeMobileNumber(values['phone']!) ?? values['phone'];
    final documentSide = step == frontStep ? 'front' : 'back';
    final canReplaceSide =
        widget.revision == null ||
        correctionDocumentSides.contains(documentSide);
    return Scaffold(
      appBar: AppBar(
        title: Text(tr(c, 'Customer registration', 'تسجيل العميل')),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            if (!configurationLoaded) ...[
              const Center(child: NpayLoader()),
              if (error.isNotEmpty) ...[
                Text(error),
                TextButton(
                  onPressed: loadConfiguration,
                  child: const Text('Retry'),
                ),
              ],
            ] else if (synthetic && caseId == null) ...[
              const Text(
                'Staging creates a sample customer and two marked test documents for compliance review.',
              ),
              if (error.isNotEmpty) Text(error),
              FilledButton(
                onPressed: busy
                    ? null
                    : () async {
                        setState(() {
                          busy = true;
                          error = '';
                        });
                        try {
                          final id = await widget.repo.registerStagingCustomer(
                            requestId,
                            widget.revision,
                          );
                          if (mounted) {
                            setState(() => caseId = id);
                            widget.onSubmitted?.call();
                          }
                        } catch (e) {
                          if (mounted) setState(() => error = errorText(e));
                        } finally {
                          if (mounted) setState(() => busy = false);
                        }
                      },
                child: const Text('Submit synthetic customer'),
              ),
            ] else if (!onboardingEnabled && !synthetic) ...[
              Text(
                error.isNotEmpty
                    ? error
                    : 'Real customer onboarding is unavailable. Contact the Npay administrator.',
              ),
              TextButton(
                onPressed: loadConfiguration,
                child: const Text('Retry'),
              ),
            ] else if (caseId != null) ...[
              const Icon(Icons.task_alt, size: 52),
              SectionHeading(
                tr(
                  c,
                  'Submitted for compliance review',
                  'تم الإرسال لمراجعة الامتثال',
                ),
              ),
              SelectableText(caseId!),
              Text(
                tr(
                  c,
                  'The customer record and encrypted document images were saved. Phone remains unverified. Emirates ID checks remain pending until a compliance reviewer records the outcome; transfers stay locked until phone verification is completed.',
                  'تم حفظ بيانات العميل وصور الهوية المشفرة. تبقى مراجعة الهوية معلقة حتى يسجل مسؤول الامتثال النتيجة.',
                ),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(c, true),
                child: Text(tr(c, 'Done', 'تم')),
              ),
            ] else ...[
              if (busy)
                const NpayLoader()
              else
                LinearProgressIndicator(value: (step + 1) / titles.length),
              SectionHeading(tr(c, titles[step], titles[step])),
              if (widget.revision != null && widget.revisionData != null) ...[
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Correction requested',
                          style: Theme.of(c).textTheme.titleSmall,
                        ),
                        if (widget.revisionData!['fullRevision'] == true)
                          const Text(
                            'This older request did not list individual items. Review all customer details and replace any information or ID image that the compliance note asks you to correct.',
                          ),
                        if ((widget.revisionData!['correctionReason'] ?? '')
                            .toString()
                            .isNotEmpty)
                          Text(
                            widget.revisionData!['correctionReason'].toString(),
                          ),
                        if (correctionFields.isNotEmpty)
                          Text(
                            'Update fields: ${correctionFields.map((key) => fields[key] ?? key).join(', ')}',
                          ),
                        if (correctionDocumentSides.isNotEmpty)
                          Text(
                            'Replace ID image: ${correctionDocumentSides.join(', ')}',
                          ),
                        for (final entry in correctionReasons.entries)
                          if (entry.value.trim().isNotEmpty)
                            Text(
                              '${entry.key.split(':').last}: ${entry.value}',
                            ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 10),
              ],
              Text(
                tr(
                  c,
                  'Step ${step + 1} of ${titles.length}',
                  'الخطوة ${step + 1} من ${titles.length}',
                ),
              ),
              const SizedBox(height: 16),
              if (step == 0)
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  value: consent,
                  onChanged: busy
                      ? null
                      : (v) => setState(() => consent = v == true),
                  title: Text(
                    tr(
                      c,
                      'The customer has given consent for Npay to collect and review these identity details and documents.',
                      'وافق العميل على جمع بيانات الهوية والمستندات ومراجعتها لدى نPay.',
                    ),
                  ),
                ),
              if (step == identityStep &&
                  supportsLiveScan &&
                  (widget.revision == null ||
                      correctionDocumentSides.isNotEmpty)) ...[
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Scan Emirates ID',
                          style: Theme.of(c).textTheme.titleMedium,
                        ),
                        const SizedBox(height: 6),
                        const Text(
                          'Hold the front of the card steady, then turn it over when prompted. Each side is captured automatically.',
                        ),
                        const SizedBox(height: 10),
                        OutlinedButton.icon(
                          onPressed: busy ? null : scanEmiratesId,
                          icon: const NpayIcon(NpayArt.emiratesId, size: 26),
                          label: Text(
                            docs.containsKey('front') &&
                                    docs.containsKey('back')
                                ? 'Rescan front and back'
                                : 'Scan front and back',
                          ),
                        ),
                        if (scanMessage.isNotEmpty) ...[
                          const SizedBox(height: 8),
                          Text(scanMessage),
                        ],
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
              ],
              if (step == 1 || step == identityStep || step == addressStep)
                for (final e in fields.entries.where(
                  (e) => step == 1
                      ? e.key == 'phone'
                      : step == identityStep
                      ? [
                          'name',
                          'emiratesId',
                          'nationality',
                          'dateOfBirth',
                          'issueDate',
                          'expiryDate',
                        ].contains(e.key)
                      : ['residence', 'address', 'occupation'].contains(e.key),
                ))
                  Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: TextField(
                      key: ValueKey('kyc-${e.key}'),
                      controller: controllers[e.key],
                      maxLines: e.key == 'name' ? 2 : 1,
                      readOnly:
                          [
                            'dateOfBirth',
                            'issueDate',
                            'expiryDate',
                          ].contains(e.key) ||
                          (widget.revision != null &&
                              !correctionFields.contains(e.key)),
                      onTap:
                          [
                                'dateOfBirth',
                                'issueDate',
                                'expiryDate',
                              ].contains(e.key) &&
                              (widget.revision == null ||
                                  correctionFields.contains(e.key))
                          ? () => _pickDate(e.key)
                          : null,
                      keyboardType: e.key == 'phone'
                          ? TextInputType.phone
                          : TextInputType.text,
                      autocorrect: false,
                      textCapitalization: TextCapitalization.words,
                      decoration: InputDecoration(
                        labelText: e.key == 'phone'
                            ? 'Customer mobile number (05… or +country code…)'
                            : e.key == 'nationality'
                            ? 'Nationality (2-letter code or country name)'
                            : e.key == 'residence'
                            ? 'Country of residence (2-letter code or country name)'
                            : e.value,
                        helperText: correctionFields.contains(e.key)
                            ? 'Compliance requested a correction to this field.'
                            : scanSuggestedKeys.contains(e.key)
                            ? 'Scan result: verify against the ID'
                            : e.key == 'nationality'
                            ? 'For example: India or IN'
                            : e.key == 'residence'
                            ? 'For example: United Arab Emirates or AE'
                            : null,
                        border: const OutlineInputBorder(),
                        suffixIcon:
                            [
                              'dateOfBirth',
                              'issueDate',
                              'expiryDate',
                            ].contains(e.key)
                            ? const Icon(Icons.calendar_month_outlined)
                            : null,
                      ),
                      onChanged: (v) => setState(() {
                        values[e.key] = v.trim();
                        scanSuggestedKeys.remove(e.key);
                        error = '';
                        if (e.key == 'phone') {
                          codeSent = false;
                          phoneVerified = false;
                          smsInfo = '';
                          smsMessageId = null;
                        }
                      }),
                    ),
                  ),
              if (step == 1 && !phoneVerificationRequired)
                const Text(
                  'Phone verification is temporarily disabled. This number will remain unverified and transfers will stay locked.',
                ),
              if (phoneVerificationRequired && step == 2) ...[
                Text(
                  tr(
                    c,
                    'Enter the six-digit code sent directly to $customerPhone.',
                    'أدخل الرمز المكون من ستة أرقام المرسل إلى $customerPhone.',
                  ),
                ),
                if (smsInfo.isNotEmpty) Text(smsInfo),
                if (smsMessageId != null)
                  TextButton(
                    onPressed: busy ? null : refreshSmsStatus,
                    child: Text(
                      tr(
                        c,
                        'Refresh SMS delivery status',
                        'تحديث حالة تسليم الرسالة',
                      ),
                    ),
                  ),
                TextField(
                  keyboardType: TextInputType.number,
                  maxLength: 6,
                  decoration: const InputDecoration(labelText: 'SMS code'),
                  onChanged: (v) => phoneCode = v,
                ),
                FilledButton(
                  onPressed: busy || !codeSent ? null : verifyCode,
                  child: Text(
                    tr(c, 'Verify phone number', 'تحقق من رقم الهاتف'),
                  ),
                ),
                TextButton(
                  onPressed: busy ? null : sendCode,
                  child: Text(
                    tr(
                      c,
                      codeSent ? 'Send a new code' : 'Send verification code',
                      codeSent ? 'إرسال رمز جديد' : 'إرسال رمز التحقق',
                    ),
                  ),
                ),
              ],
              if (step == frontStep || step == backStep) ...[
                RecordPanel(
                  glyph: documentSide == 'front'
                      ? NpayGlyphName.idFront
                      : NpayGlyphName.idBack,
                  title: step == frontStep
                      ? 'Front of Emirates ID'
                      : 'Back of Emirates ID',
                  subtitle: docs.containsKey(documentSide)
                      ? correctionDocumentSides.contains(documentSide)
                            ? 'Correction requested. Replace this image, then preview it.'
                            : 'Image loaded. Tap the preview to inspect it or replace it.'
                      : correctionDocumentSides.contains(documentSide)
                      ? 'Compliance requested a clearer image of this side.'
                      : supportsLiveScan
                      ? 'Scan this side or choose an image.'
                      : 'Choose an image of this side.',
                  action: !supportsLiveScan || busy || !canReplaceSide
                      ? null
                      : () => scanEmiratesId(onlySide: documentSide),
                ),
                const SizedBox(height: 12),
                if (docs.containsKey(documentSide)) ...[
                  InkWell(
                    onTap: () => viewDocument(documentSide),
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(12),
                      child: Image.memory(
                        base64Decode(docs[documentSide]!),
                        height: 220,
                        width: double.infinity,
                        fit: BoxFit.contain,
                      ),
                    ),
                  ),
                  TextButton.icon(
                    onPressed: () => viewDocument(documentSide),
                    icon: const Icon(Icons.zoom_in),
                    label: const Text('View full image'),
                  ),
                ],
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    if (supportsLiveScan)
                      OutlinedButton.icon(
                        onPressed: busy || !canReplaceSide
                            ? null
                            : () => scanEmiratesId(onlySide: documentSide),
                        icon: const NpayGlyph(NpayGlyphName.scanAgain),
                        label: Text(
                          docs.containsKey(documentSide)
                              ? 'Scan this side again'
                              : 'Scan this side',
                        ),
                      ),
                    OutlinedButton.icon(
                      onPressed: busy || !canReplaceSide
                          ? null
                          : () => chooseDocument(documentSide),
                      icon: const NpayGlyph(NpayGlyphName.gallery),
                      label: const Text('Choose from gallery'),
                    ),
                  ],
                ),
                Text(
                  tr(
                    c,
                    'Images are encrypted before database storage and are visible only in the compliance review flow.',
                    'تُشفّر الصور قبل حفظها في قاعدة البيانات ولا تظهر إلا ضمن مراجعة الامتثال.',
                  ),
                ),
              ],
              if (step == reviewStep) ...[
                const SectionHeading('Emirates ID'),
                CupertinoSlidingSegmentedControl<String>(
                  groupValue: reviewSide,
                  children: const {
                    'front': Text('Front'),
                    'back': Text('Back'),
                  },
                  onValueChanged: (side) {
                    if (side != null) setState(() => reviewSide = side);
                  },
                ),
                const SizedBox(height: 12),
                AspectRatio(
                  aspectRatio: 1.59,
                  child: Material(
                    color: Theme.of(c).colorScheme.surface,
                    borderRadius: BorderRadius.circular(12),
                    clipBehavior: Clip.antiAlias,
                    child: docs[reviewSide] == null
                        ? const Center(child: Text('Image missing'))
                        : InkWell(
                            onTap: () => viewDocument(reviewSide),
                            child: Image.memory(
                              base64Decode(docs[reviewSide]!),
                              fit: BoxFit.contain,
                              semanticLabel: 'Emirates ID ($reviewSide)',
                            ),
                          ),
                  ),
                ),
                TextButton.icon(
                  onPressed: docs[reviewSide] == null
                      ? null
                      : () => viewDocument(reviewSide),
                  icon: const Icon(Icons.zoom_in),
                  label: const Text('View full image'),
                ),
                const SectionHeading('Application details'),
                Table(
                  columnWidths: const {
                    0: FlexColumnWidth(0.95),
                    1: FlexColumnWidth(1.05),
                  },
                  defaultVerticalAlignment: TableCellVerticalAlignment.middle,
                  border: TableBorder(
                    horizontalInside: BorderSide(
                      color: Theme.of(c).dividerColor,
                    ),
                  ),
                  children: [
                    for (final field in fields.entries)
                      TableRow(
                        children: [
                          Padding(
                            padding: const EdgeInsetsDirectional.fromSTEB(
                              8,
                              12,
                              12,
                              12,
                            ),
                            child: Text(
                              field.value,
                              style: Theme.of(c).textTheme.bodySmall,
                            ),
                          ),
                          Padding(
                            padding: const EdgeInsets.all(8),
                            child: Text(
                              values[field.key]!.trim().isEmpty
                                  ? '\u2014'
                                  : values[field.key]!.trim(),
                            ),
                          ),
                        ],
                      ),
                  ],
                ),
                const ListTile(
                  title: Text('Evidence'),
                  subtitle: Text(
                    'Front and back of Emirates ID attached · Compliance identity review pending',
                  ),
                ),
                ListTile(
                  title: const Text('Phone verification'),
                  subtitle: Text(
                    phoneVerified
                        ? 'Verified by SMS'
                        : 'Unverified. Transfers remain locked until phone verification is completed.',
                  ),
                ),
              ],
              if ((!phoneVerificationRequired || step != 2) &&
                  step != reviewStep)
                FilledButton(
                  onPressed: busy ? null : _continue,
                  child: Text(tr(c, 'Continue', 'متابعة')),
                ),
              if (step == identityStep && _dateIssue() != null && error.isEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text(
                    _dateIssue()!,
                    style: TextStyle(color: Theme.of(c).colorScheme.error),
                  ),
                ),
              if (step == reviewStep)
                FilledButton(
                  onPressed: busy ? null : submit,
                  child: Text(tr(c, 'Submit for review', 'إرسال للمراجعة')),
                ),
              if (step > 0)
                TextButton(
                  onPressed: busy ? null : () => setState(() => step--),
                  child: Text(tr(c, 'Back', 'رجوع')),
                ),
              if (error.isNotEmpty)
                Text(
                  error,
                  style: TextStyle(color: Theme.of(c).colorScheme.error),
                ),
            ],
          ],
        ),
      ),
    );
  }
}
