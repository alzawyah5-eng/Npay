import 'dart:convert';
import 'package:file_selector/file_selector.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_loader.dart';
import '../../../shared/form_body.dart';
import '../../../shared/date_wheel_picker.dart';
import '../bloc/onboarding_cubit.dart';

const personalFields = {
  'name': 'Full name',
  'email': 'Email address',
  'mobile': 'Mobile number',
  'nationality': 'Nationality',
  'emiratesId': 'Emirates ID number',
  'idExpiry': 'Emirates ID expiry date',
  'address': 'Address',
};
const businessFields = {
  'company': 'Company / shop name',
  'licenseNumber': 'Trade license number',
  'licenseExpiry': 'Trade license expiry date',
  'businessAddress': 'Business address',
};
const documents = {
  'idFront': 'Emirates ID front',
  'idBack': 'Emirates ID back',
  'tradeLicense': 'Trade license',
  'agreement': 'Signed agent agreement',
};
const steps = [
  'Personal information',
  'Business information',
  'Document uploads',
  'Mobile sign-in',
];

class OnboardingPage extends StatelessWidget {
  const OnboardingPage({super.key});
  @override
  Widget build(BuildContext context) =>
      BlocBuilder<OnboardingCubit, OnboardingState>(
        builder: (context, state) {
          final cubit = context.read<OnboardingCubit>();
          if (!state.loaded) {
            return FormBody(
              children: [
                if (state.busy) const NpayLoader(),
                if (state.error != null) Text(state.error!),
                if (!state.busy)
                  OutlinedButton(
                    onPressed: cubit.load,
                    child: const Text('Load agent'),
                  ),
              ],
            );
          }
          final agent = state.agent;
          return FormBody(
            children: [
              Text(
                'Your agent',
                style: Theme.of(context).textTheme.headlineMedium,
              ),
              if (agent != null)
                ListTile(title: Text(agent.name), subtitle: Text(agent.email))
              else ...[
                const Text('No agent added yet.'),
                FilledButton(
                  onPressed: () => showDialog<void>(
                    context: context,
                    barrierDismissible: false,
                    builder: (_) => _AgentDialog(cubit: cubit),
                  ),
                  child: const Text('Add agent'),
                ),
              ],
            ],
          );
        },
      );
}

class _AgentDialog extends StatefulWidget {
  const _AgentDialog({required this.cubit});
  final OnboardingCubit cubit;
  @override
  State<_AgentDialog> createState() => _AgentDialogState();
}

class _AgentDialogState extends State<_AgentDialog> {
  final inputs = {
    for (final key in [
      ...personalFields.keys,
      ...businessFields.keys,
      'password',
    ])
      key: TextEditingController(),
  };
  final form = GlobalKey<FormState>();
  final uploads = <String, XFile>{};
  int step = 0;
  bool busy = false;
  String? error;

  @override
  void dispose() {
    for (final controller in inputs.values) {
      controller.dispose();
    }
    super.dispose();
  }

  String? validate(String key, String? input) {
    final value = (input ?? '').trim();
    if (value.isEmpty) return 'This field is required.';
    if (key == 'email' &&
        !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(value)) {
      return 'Enter a valid email address.';
    }
    if (key == 'mobile' &&
        (!RegExp(r'^\+?[0-9 ()-]+$').hasMatch(value) ||
            !RegExp(
              r'^\d{7,15}$',
            ).hasMatch(value.replaceAll(RegExp(r'\D'), '')))) {
      return 'Enter a valid mobile number.';
    }
    if (key == 'emiratesId' &&
        !RegExp(
          r'^784\d{12}$',
        ).hasMatch(value.replaceAll(RegExp(r'[- ]'), ''))) {
      return 'Enter a 15-digit Emirates ID starting with 784.';
    }
    if (key == 'password' && (input!.length < 8 || input.length > 128)) {
      return 'Use 8 to 128 characters.';
    }
    if (key.endsWith('Expiry')) {
      final date = DateTime.tryParse(value);
      if (date == null || date.toIso8601String().split('T').first != value) {
        return 'Use a valid date in YYYY-MM-DD format.';
      }
    }
    return null;
  }

  Future<void> choose(String key) async {
    try {
      const types = XTypeGroup(
        label: 'Documents',
        extensions: ['pdf', 'jpg', 'jpeg', 'png'],
        mimeTypes: ['image/jpeg', 'image/png', 'application/pdf'],
        uniformTypeIdentifiers: ['public.jpeg', 'public.png', 'com.adobe.pdf'],
      );
      final file = await openFile(acceptedTypeGroups: [types]);
      if (file == null) return;
      final size = await file.length();
      if (size == 0 || size > 2097152) {
        throw StateError('Choose a non-empty file of up to 2 MiB.');
      }
      if (mounted) {
        setState(() {
          uploads[key] = file;
          error = null;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(
          () => error = e is StateError
              ? e.message.toString()
              : 'Could not open the document.',
        );
      }
    }
  }

  void move(int delta) {
    FocusScope.of(context).unfocus();
    setState(() {
      step += delta;
      error = null;
    });
  }

  Future<void> advance() async {
    if (busy || !form.currentState!.validate()) return;
    if (step == 2 && uploads.length != documents.length) {
      setState(() => error = 'Attach all four documents to continue.');
      return;
    }
    if (step < steps.length - 1) {
      move(1);
      return;
    }
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final encoded = <String, String>{};
      for (final entry in uploads.entries) {
        final bytes = await entry.value.readAsBytes();
        if (bytes.isEmpty || bytes.length > 2097152) {
          throw StateError('Choose a non-empty file of up to 2 MiB.');
        }
        encoded[entry.key] = base64Encode(bytes);
      }
      if (!mounted) return;
      await widget.cubit.submit({
        for (final e in inputs.entries) e.key: e.value.text,
        'documents': encoded,
      });
      if (!mounted) return;
      final result = widget.cubit.state;
      if (result.agent != null) {
        Navigator.of(context).pop();
        return;
      }
      setState(() => error = result.error ?? 'Could not add the agent.');
    } catch (e) {
      if (mounted) {
        setState(
          () => error = e is StateError
              ? e.message.toString()
              : 'Could not read the documents.',
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final fields = switch (step) {
      0 => personalFields,
      1 => businessFields,
      3 => const {'password': 'Agent password'},
      _ => const <String, String>{},
    };
    return PopScope(
      canPop: !busy,
      child: Dialog.fullscreen(
        child: Scaffold(
          appBar: AppBar(
            automaticallyImplyLeading: false,
            title: const Text('Add agent'),
            actions: [
              TextButton(
                onPressed: busy ? null : () => Navigator.pop(context),
                child: const Text('Cancel'),
              ),
            ],
          ),
          body: SafeArea(
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 520),
                child: Column(
                  children: [
                    Expanded(
                      child: Form(
                        key: form,
                        child: SingleChildScrollView(
                          key: ValueKey(step),
                          padding: const EdgeInsets.all(20),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Text('Step ${step + 1} of ${steps.length}'),
                              Padding(
                                padding: const EdgeInsets.symmetric(
                                  vertical: 12,
                                ),
                                child: Text(
                                  steps[step],
                                  style: Theme.of(
                                    context,
                                  ).textTheme.headlineSmall,
                                ),
                              ),
                              if (step == 3)
                                Text(
                                  'The agent will sign in to the mobile app with ${inputs['email']!.text.trim()} and this password.',
                                ),
                              for (final entry in fields.entries)
                                Padding(
                                  padding: const EdgeInsets.only(bottom: 12),
                                  child: TextFormField(
                                    key: ValueKey(entry.key),
                                    controller: inputs[entry.key],
                                    enabled: !busy,
                                    obscureText: entry.key == 'password',
                                    autocorrect: false,
                                    keyboardType: entry.key == 'email'
                                        ? TextInputType.emailAddress
                                        : entry.key == 'mobile'
                                        ? TextInputType.phone
                                        : TextInputType.text,
                                    decoration: InputDecoration(
                                      labelText: entry.value,
                                      suffixIcon:
                                          entry.key.endsWith('Expiry') && !busy
                                          ? NpayDateFieldButton(
                                              controller: inputs[entry.key]!,
                                              title: entry.value,
                                            )
                                          : null,
                                      hintText: entry.key.endsWith('Expiry')
                                          ? 'YYYY-MM-DD'
                                          : null,
                                    ),
                                    validator: (value) =>
                                        validate(entry.key, value),
                                  ),
                                ),
                              if (step == 2) ...[
                                const Text(
                                  'PDF, JPEG or PNG. Up to 2 MiB per file.',
                                ),
                                for (final d in documents.entries)
                                  OutlinedButton(
                                    onPressed: () => choose(d.key),
                                    child: Text(
                                      uploads[d.key] == null
                                          ? d.value
                                          : '${d.value} · ${uploads[d.key]!.name}',
                                    ),
                                  ),
                              ],
                              if (error != null)
                                Semantics(
                                  liveRegion: true,
                                  child: Text(
                                    error!,
                                    style: TextStyle(
                                      color: Theme.of(
                                        context,
                                      ).colorScheme.error,
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        ),
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.end,
                        children: [
                          if (step > 0)
                            TextButton(
                              onPressed: busy ? null : () => move(-1),
                              child: const Text('Back'),
                            ),
                          FilledButton(
                            onPressed: busy ? null : advance,
                            child: Text(
                              busy
                                  ? 'Adding agent…'
                                  : step == steps.length - 1
                                  ? 'Add agent'
                                  : 'Continue',
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
