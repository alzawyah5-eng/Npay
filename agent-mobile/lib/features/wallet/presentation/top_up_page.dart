import 'dart:convert';
import 'package:file_selector/file_selector.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_loader.dart';
import '../../../shared/npay_glyph.dart';
import '../../../shared/form_body.dart';
import '../bloc/top_up_cubit.dart';

class TopUpPage extends StatefulWidget {
  const TopUpPage({super.key});
  @override
  State<TopUpPage> createState() => _TopUpPageState();
}

class _TopUpPageState extends State<TopUpPage> {
  final amount = TextEditingController();
  late Future<List<Map<String, dynamic>>> missing;
  Map<String, dynamic>? existing;
  String? document, filename, fileError;
  bool picking = false;
  @override
  void initState() {
    super.initState();
    missing = context.read<TopUpCubit>().repository.missingReceipts();
  }

  String displayAmount(Map<String, dynamic> row) {
    final cents = row['amountMinor'].toString().padLeft(3, '0');
    return 'AED ${cents.substring(0, cents.length - 2)}.${cents.substring(cents.length - 2)}';
  }

  void selectRequest(Map<String, dynamic>? row) {
    setState(() {
      existing = row;
      document = null;
      filename = null;
      fileError = null;
    });
  }

  Future<void> selectFile() async {
    setState(() {
      picking = true;
      fileError = null;
    });
    try {
      const types = XTypeGroup(
        label: 'Payment receipt',
        extensions: ['pdf', 'jpg', 'jpeg', 'png'],
        mimeTypes: ['application/pdf', 'image/jpeg', 'image/png'],
        uniformTypeIdentifiers: ['com.adobe.pdf', 'public.jpeg', 'public.png'],
      );
      final file = await openFile(acceptedTypeGroups: [types]);
      if (file == null) return;
      if (await file.length() > 2097152) throw const FormatException();
      final bytes = await file.readAsBytes();
      if (bytes.isEmpty || bytes.length > 2097152) {
        throw const FormatException();
      }
      if (mounted) {
        setState(() {
          document = base64Encode(bytes);
          filename = file.name;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          document = null;
          filename = null;
          fileError = 'Choose a readable PDF, JPEG or PNG up to 2 MiB.';
        });
      }
    } finally {
      if (mounted) {
        setState(() {
          picking = false;
        });
      }
    }
  }

  @override
  void dispose() {
    amount.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Wallet top-up')),
    body: BlocBuilder<TopUpCubit, TopUpState>(
      builder: (context, state) => FormBody(
        children: state.sent
            ? [
                Text(
                  existing == null
                      ? 'Top-up request submitted with receipt'
                      : 'Receipt attached to your existing request',
                ),
                Text(
                  existing == null
                      ? 'AED ${amount.text.trim()}'
                      : displayAmount(existing!),
                ),
                FilledButton(
                  onPressed: () => Navigator.pop(context),
                  child: const Text('Done'),
                ),
              ]
            : [
                if (existing == null)
                  FutureBuilder<List<Map<String, dynamic>>>(
                    future: missing,
                    builder: (context, snapshot) {
                      if (snapshot.connectionState == ConnectionState.waiting) {
                        return const NpayLoader();
                      }
                      if (snapshot.hasError) {
                        return TextButton(
                          onPressed: () => setState(() {
                            missing = context
                                .read<TopUpCubit>()
                                .repository
                                .missingReceipts();
                          }),
                          child: const Text('Retry loading existing requests'),
                        );
                      }
                      final rows = snapshot.data ?? [];
                      if (rows.isEmpty) return const SizedBox.shrink();
                      return Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('Requests needing a receipt'),
                          for (final row in rows)
                            ListTile(
                              title: Text(displayAmount(row)),
                              subtitle: Text('${row['status']} · ${row['id']}'),
                              trailing: const NpayGlyph(NpayGlyphName.attachment),
                              onTap: state.busy || picking
                                  ? null
                                  : () => selectRequest(row),
                            ),
                        ],
                      );
                    },
                  )
                else ...[
                  Text('Attach receipt · ${displayAmount(existing!)}'),
                  SelectableText(existing!['id'] as String),
                  TextButton(
                    onPressed: state.busy || picking
                        ? null
                        : () => selectRequest(null),
                    child: const Text('Back to new request'),
                  ),
                ],
                if (existing == null)
                  TextField(
                    controller: amount,
                    enabled: !state.busy,
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    decoration: const InputDecoration(
                      labelText: 'Amount (AED)',
                    ),
                  ),
                const Text(
                  'Attach the bank transfer receipt or deposit slip showing the amount, date and reference. PDF, JPEG or PNG, up to 2 MiB.',
                ),
                OutlinedButton.icon(
                  onPressed: state.busy || picking ? null : selectFile,
                  icon: const NpayGlyph(NpayGlyphName.attachment),
                  label: Text(filename ?? 'Choose payment receipt'),
                ),
                if (state.busy) const NpayLoader(),
                if (fileError != null) Text(fileError!),
                FilledButton(
                  onPressed: state.busy || picking || document == null
                      ? null
                      : () => context.read<TopUpCubit>().submit(
                          amount.text,
                          document!,
                          existingId: existing?['id'] as String?,
                        ),
                  child: Text(
                    state.busy
                        ? 'Submitting…'
                        : existing == null
                        ? 'Request top-up'
                        : 'Attach to this request',
                  ),
                ),
                if (state.error != null) Text(state.error!),
              ],
      ),
    ),
  );
}
