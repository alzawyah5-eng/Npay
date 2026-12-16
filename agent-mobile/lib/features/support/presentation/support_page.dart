import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_loader.dart';
import '../../../core/api.dart';
import '../../accounts/bloc/session_bloc.dart' show errorText;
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
  int descriptionLength = 0;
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
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 640),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 28),
            children: [
              if (sent != null) ...[
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(
                          Icons.check_circle_outline_rounded,
                          color: Theme.of(c).colorScheme.primary,
                          size: 30,
                        ),
                        const SizedBox(height: 14),
                        Text(
                          tr(c, 'Request received', 'تم استلام الطلب'),
                          style: Theme.of(c).textTheme.titleLarge,
                        ),
                        const SizedBox(height: 8),
                        const Text(
                          'Your Npay administrator can review this support request.',
                        ),
                        const SizedBox(height: 16),
                        Text(
                          'Request reference',
                          style: Theme.of(c).textTheme.labelLarge,
                        ),
                        const SizedBox(height: 6),
                        SelectableText(sent!),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: () => Navigator.pop(c),
                  child: const Text('Done'),
                ),
              ] else ...[
                if (widget.deletion)
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(18),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Icon(
                            Icons.info_outline_rounded,
                            color: Theme.of(c).colorScheme.primary,
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Text(
                              tr(
                                c,
                                'Send a deletion request to your Npay administrator? You will receive a request reference.',
                                'هل تريد إرسال طلب حذف إلى مسؤول Npay؟ ستحصل على رقم مرجعي للطلب.',
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  )
                else ...[
                  TextField(
                    controller: ref,
                    enabled: !busy,
                    onChanged: changed,
                    textInputAction: TextInputAction.next,
                    decoration: const InputDecoration(
                      labelText: 'Reference (optional)',
                      hintText: 'Transfer or request reference',
                      prefixIcon: Icon(Icons.tag_rounded),
                    ),
                  ),
                  const SizedBox(height: 16),
                  DropdownButtonFormField<String>(
                    initialValue: category,
                    isExpanded: true,
                    menuMaxHeight: 280,
                    borderRadius: BorderRadius.circular(16),
                    dropdownColor: Theme.of(c).colorScheme.surface,
                    icon: Icon(
                      Icons.keyboard_arrow_down_rounded,
                      color: Theme.of(c).colorScheme.primary,
                    ),
                    decoration: const InputDecoration(
                      labelText: 'Issue category',
                      prefixIcon: Icon(Icons.folder_open_rounded),
                    ),
                    items: [
                      for (final v in [
                        'account',
                        'transfer',
                        'wallet',
                        'identity',
                      ])
                        DropdownMenuItem(value: v, child: Text(titleCase(v))),
                    ],
                    selectedItemBuilder: (context) => [
                      for (final v in [
                        'account',
                        'transfer',
                        'wallet',
                        'identity',
                      ])
                        Align(
                          alignment: AlignmentDirectional.centerStart,
                          child: Text(
                            titleCase(v),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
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
                  const SizedBox(height: 16),
                  TextField(
                    controller: description,
                    enabled: !busy,
                    onChanged: (value) {
                      setState(() => descriptionLength = value.length);
                      changed(value);
                    },
                    minLines: 4,
                    maxLines: 6,
                    maxLength: 500,
                    textCapitalization: TextCapitalization.sentences,
                    decoration: const InputDecoration(
                      labelText: 'Description',
                      hintText: 'How can we help?',
                      alignLabelWithHint: true,
                      prefixIcon: Padding(
                        padding: EdgeInsets.only(bottom: 66),
                        child: Icon(Icons.edit_note_rounded),
                      ),
                      counterText: '',
                    ),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(
                        Icons.lock_outline_rounded,
                        size: 16,
                        color: Theme.of(c).colorScheme.onSurfaceVariant,
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          'Keep identity numbers, wallet details and passwords private.',
                          style: Theme.of(c).textTheme.bodySmall?.copyWith(
                            color: Theme.of(c).colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Text(
                        '$descriptionLength/500',
                        style: Theme.of(c).textTheme.labelMedium?.copyWith(
                          color: Theme.of(c).colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ],
                if (busy) const NpayLoader(),
                if (error != null)
                  Text(
                    error!,
                    style: TextStyle(color: Theme.of(c).colorScheme.error),
                  ),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: busy ? null : submit,
                  style: FilledButton.styleFrom(
                    minimumSize: const Size.fromHeight(54),
                  ),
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
      ),
    ),
  );
}
