import 'dart:convert';
import 'package:material_ui/material_ui.dart';
import '../core/api.dart';
import '../shared/date_wheel_picker.dart';

class CommandSpec {
  final String screen, title, path;
  final Map<String, String> fields;
  final bool get;
  const CommandSpec(this.screen, this.title, this.path, this.fields, {this.get = false});
}
const activationSpec = CommandSpec('Login', 'Activate verified invitation', 'auth/activate', {'activationToken': 'Invitation token', 'emailCode': 'Mock verified email code', 'phoneCode': 'Mock verified phone code', 'password': 'Choose password (14–128 characters)', 'code': 'Enrolled MFA code'});
const commands = [
  CommandSpec('Customers', 'Register customer with consent', 'customers', {'name': 'Synthetic customer name', 'phone': '+999 synthetic phone', 'consent': 'true after customer consent'}),
  CommandSpec('Customers', 'Verify customer phone', 'customers/{id}/verify-phone', {'id': 'Customer ID', 'code': 'Local synthetic phone code'}),
  CommandSpec('Emirates ID', 'Enter manual identity fields', 'customers/{id}/identity', {'id': 'Customer ID', 'name': 'Synthetic legal name', 'idNumber': 'SYNTH- identity number', 'dob': 'YYYY-MM-DD', 'nationality': 'Synthetic nationality', 'issueDate': 'YYYY-MM-DD', 'expiryDate': 'YYYY-MM-DD', 'address': 'Synthetic address', 'residenceStatus': 'Synthetic residence', 'countryOfBirth': 'Synthetic country', 'occupation': 'Synthetic occupation', 'expectedActivity': 'Expected synthetic activity'}),
  CommandSpec('Emirates ID', 'Capture synthetic front fixture', 'customers/{id}/documents', {'id': 'Customer ID', 'side': 'front', 'fixture': 'SYNTHETIC_ID_FRONT', 'quality': 'PASS'}),
  CommandSpec('Emirates ID', 'Capture synthetic back fixture', 'customers/{id}/documents', {'id': 'Customer ID', 'side': 'back', 'fixture': 'SYNTHETIC_ID_BACK', 'quality': 'PASS'}),
  CommandSpec('Emirates ID', 'Submit OCR suggestions and independent review', 'customers/{id}/submit-kyc', {'id': 'Customer ID'}),
  CommandSpec('Beneficiaries', 'Create beneficiary', 'customers/{id}/beneficiaries', {'id': 'Customer ID', 'name': 'Synthetic beneficiary name', 'route': 'BDT_BKASH or PHP_GCASH', 'wallet': 'SYNTH-123456789'}),
  CommandSpec('Send money', 'Request exact quote', 'quotes', {'customerId': 'Approved customer ID', 'beneficiaryId': 'Beneficiary ID', 'amount': 'Send amount in AED minor units'}),
  CommandSpec('Send money', 'Confirm quote and reserve', 'transfers', {'quoteId': 'Quote ID', 'paymentId': 'Separately verified payment ID', 'consent': 'true after exact quote acceptance', 'acceptedQuoteHash': 'SHA-256 of exact JSON quote', 'scenario': 'success, unknown or no-debit'}),
  CommandSpec('History & receipts', 'View authoritative receipt', 'transfers/{id}/receipt', {'id': 'Completed transfer ID'}, get: true),
  CommandSpec('Top-up requests', 'Request additional allocation', 'agent/top-up-requests', {'amount': 'AED minor units'}),
];
class CommandForm extends StatefulWidget {
  final NpayApi api;
  final CommandSpec spec;
  final Future<void> Function() onChanged;
  const CommandForm({super.key, required this.api, required this.spec, required this.onChanged});
  @override
  State<CommandForm> createState() => _CommandFormState();
}
class _CommandFormState extends State<CommandForm> {
  final dateControllers = <String, TextEditingController>{};
  @override
  void dispose() {
    for (final controller in dateControllers.values) { controller.dispose(); }
    super.dispose();
  }
  final form = GlobalKey<FormState>();
  final Map<String, String> values = {};
  bool busy = false;
  String result = '';
  @override
  Widget build(BuildContext context) => Form(key: form, child: Padding(padding: const EdgeInsets.all(12), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    ...widget.spec.fields.entries.map((field) {
      final title = const {'dob': 'Date of birth', 'issueDate': 'ID issue date', 'expiryDate': 'ID expiry date'}[field.key];
      final controller = title == null ? null : dateControllers.putIfAbsent(field.key, TextEditingController.new);
      return Padding(padding: const EdgeInsets.only(bottom: 12), child: TextFormField(
        controller: controller,
        decoration: InputDecoration(labelText: title ?? field.key, helperText: field.value,
          suffixIcon: controller == null ? null : NpayDateFieldButton(controller: controller, title: title!)),
        obscureText: field.key == 'password',
        validator: (value) => value == null || value.isEmpty ? 'Required' : null,
        onSaved: (value) => values[field.key] = value!,
      ));
    }),
    FilledButton(onPressed: busy ? null : () async {
      if (!form.currentState!.validate()) return;
      form.currentState!.save();
      setState(() { busy = true; result = ''; });
      try {
        final path = widget.spec.path.replaceAll('{id}', Uri.encodeComponent(values['id'] ?? ''));
        final body = <String, dynamic>{for (final entry in values.entries) if (entry.key != 'id') entry.key: entry.key == 'consent' ? entry.value == 'true' : entry.value};
        final response = await widget.api.request(path, widget.spec.get ? null : body);
        if (mounted) setState(() { result = const JsonEncoder.withIndent('  ').convert(response); });
        await widget.onChanged();
      } catch (e) { if (mounted) setState(() { result = e.toString(); }); }
      finally { if (mounted) setState(() { busy = false; }); }
    }, child: Text(busy ? 'Working…' : widget.spec.title)),
    if (result.isNotEmpty) Semantics(liveRegion: true, child: SelectableText(result)),
  ])));
}
