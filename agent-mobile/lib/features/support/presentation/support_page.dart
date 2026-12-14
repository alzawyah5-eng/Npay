import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_loader.dart';
import '../../../core/api.dart';
import '../../accounts/bloc/session_bloc.dart';
import '../../agent_workspace/presentation/workspace_widgets.dart';

class SupportPage extends StatefulWidget {
  const SupportPage(
    this.api, {
    super.key,
    this.reference,
    this.deletion = false,
  });
  final bool deletion;
  final NpayApi api;
  final String? reference;
  @override
  State<SupportPage> createState() => _SupportPageState();
}

class _SupportPageState extends State<SupportPage> {
  late final ref = TextEditingController(text: widget.reference),
      description = TextEditingController();
  late String key = widget.api.key();
  String category = 'account';
  String? sent, error;
  bool busy = false;
  @override
  void dispose() {
    ref.dispose();
    description.dispose();
    super.dispose();
  }

  void changed(String _) {
    key = widget.api.key();
  }

  Future<void> submit() async {
    if (busy || sent != null) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final r = await widget.api.request('mobile/agent-requests/support', {
        'category': category,
        if (ref.text.trim().isNotEmpty) 'reference': ref.text.trim(),
        'description': widget.deletion
            ? 'Please delete my Npay Agent account and associated personal data.'
            : description.text.trim(),
      }, key);
      if (mounted) setState(() => sent = r['id']);
    } catch (e) {
      if (mounted) setState(() => error = errorText(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext c) => Scaffold(
    appBar: AppBar(
      title: Text(
        widget.deletion
            ? tr(c, 'Delete account', 'حذف الحساب')
            : tr(c, 'Help & support', 'المساعدة والدعم'),
      ),
    ),
    body: SafeArea(
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          if (sent != null) ...[
            SectionHeading(tr(c, 'Request received', 'تم استلام الطلب')),
            SelectableText(sent!),
            const Text(
              'Your Npay administrator can review this support request.',
            ),
            FilledButton(
              onPressed: () => Navigator.pop(c),
              child: const Text('Done'),
            ),
          ] else ...[
            if (widget.deletion)
              Text(
                tr(
                  c,
                  'Send a deletion request to your Npay administrator? You will receive a request reference.',
                  'هل تريد إرسال طلب حذف إلى مسؤول Npay؟ ستحصل على رقم مرجعي للطلب.',
                ),
              )
            else ...[
              TextField(
                controller: ref,
                enabled: !busy,
                onChanged: changed,
                decoration: const InputDecoration(
                  labelText: 'Transfer or request reference (optional)',
                ),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: category,
                decoration: const InputDecoration(labelText: 'Issue category'),
                items: [
                  for (final v in ['account', 'transfer', 'wallet', 'identity'])
                    DropdownMenuItem(value: v, child: Text(titleCase(v))),
                ],
                onChanged: busy
                    ? null
                    : (v) {
                        if (v != null) {
                          setState(() => category = v);
                          changed(v);
                        }
                      },
              ),
              const SizedBox(height: 12),
              TextField(
                controller: description,
                enabled: !busy,
                onChanged: changed,
                minLines: 3,
                maxLines: 6,
                maxLength: 500,
                decoration: const InputDecoration(
                  labelText: 'Description',
                  helperText:
                      'Keep identity numbers, wallet details and passwords private.',
                  helperMaxLines: 2,
                ),
              ),
            ],
            if (busy) const NpayLoader(),
            if (error != null)
              Text(
                error!,
                style: TextStyle(color: Theme.of(c).colorScheme.error),
              ),
            FilledButton(
              onPressed: busy ? null : submit,
              child: Text(
                widget.deletion
                    ? tr(c, 'Submit deletion request', 'إرسال طلب الحذف')
                    : tr(c, 'Send to Npay support', 'إرسال إلى دعم Npay'),
              ),
            ),
          ],
        ],
      ),
    ),
  );
}
