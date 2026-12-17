import 'dart:convert';
import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_loader.dart';
import 'practice_browser.dart';
import 'practice_topics.dart';

/// This navigator owns only the example scenarios. It has no API or session.
class AgentGuide extends StatefulWidget {
  const AgentGuide({super.key, this.start});
  final String? start;
  @override
  State<AgentGuide> createState() => _AgentGuideState();
}

typedef Example = Map<String, dynamic>;

class _AgentGuideState extends State<AgentGuide> {
  AssetBundle? bundle;
  late Future<Map<String, dynamic>> catalog;
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final assets = DefaultAssetBundle.of(context);
    if (identical(bundle, assets)) return;
    bundle = assets;
    catalog = assets
        .loadString('assets/design/agent_practice.json')
        .then((s) => Map<String, dynamic>.from(jsonDecode(s)));
  }

  late final List<String> path = [if (widget.start != null) widget.start!];
  final search = TextEditingController();
  var positions = PageStorageBucket();
  PracticeTopic? topic;
  final Map<String, String> searches = {};

  @override
  void dispose() {
    search.dispose();
    super.dispose();
  }

  void change(VoidCallback fn) {
    FocusScope.of(context).unfocus();
    setState(fn);
  }

  void back() {
    if (path.isNotEmpty) {
      change(path.removeLast);
    } else if (topic != null) {
      change(() => topic = null);
    } else {
      Navigator.pop(context);
    }
  }

  void visit(String id) {
    if (path.lastOrNull == id) {
      if (id == 'transfer-unknown') {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('The sample transfer is still pending.'),
          ),
        );
      }
      return;
    }
    change(() => path.add(id));
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: path.isEmpty && topic == null,
    onPopInvokedWithResult: (popped, _) {
      if (!popped) back();
    },
    child: Scaffold(
      appBar: AppBar(
        leading: BackButton(onPressed: back),
        title: const Text('Guided practice'),
        actions: [
          if (path.isNotEmpty || topic != null)
            IconButton(
              tooltip: 'All practice scenarios',
              icon: const Icon(Icons.view_list_outlined),
              onPressed: () => change(() {
                path.clear();
                topic = null;
                positions = PageStorageBucket();
                search.clear();
              }),
            ),
        ],
      ),
      body: SafeArea(
        top: false,
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 600),
            child: PageStorage(
              bucket: positions,
              child: FutureBuilder(
                future: catalog,
                builder: (c, s) {
                  if (s.hasError) {
                    return const Center(
                      child: Text(
                        'The bundled practice scenarios could not be opened.',
                      ),
                    );
                  }
                  if (!s.hasData) {
                    return const NpayLoader();
                  }
                  final all = s.data!;
                  if (path.isEmpty) {
                    return PracticeBrowser(
                      catalog: all,
                      search: search,
                      topic: topic,
                      onTopic: (selected) => change(() => topic = selected),
                      visit: visit,
                    );
                  }
                  return lesson(c, all);
                },
              ),
            ),
          ),
        ),
      ),
    ),
  );

  Widget lesson(BuildContext c, Map<String, dynamic> all) {
    final id = path.last, page = all[id] as Example;
    final content = List<Example>.from(page['content']);
    final navigation = content
        .where(
          (p) =>
              p['kind'] == 'action' &&
              const [
                'Home',
                'Customers',
                'Transfers',
                'Wallet',
                'Profile',
              ].contains(p['label']),
        )
        .toList();
    final textQuery = searches[id]?.trim().toLowerCase() ?? '';
    final theme = Theme.of(c);
    final steps = content.where((p) => p['kind'] == 'step').firstOrNull;
    final actions = content.where(
      (part) =>
          part['kind'] == 'action' &&
          part['label'] != 'Back' &&
          !navigation.contains(part) &&
          (part['text'] as List).length == 1,
    );
    final primary = switch (id) {
      'send-customer' || 'profile' || 'retake' => null,
      'capture-front' ||
      'capture-back' ||
      'camera-permission' ||
      'signout' => actions.lastOrNull,
      _ => actions.firstOrNull,
    };
    return ListView(
      key: PageStorageKey('lesson-${path.length}-$id'),
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: const EdgeInsets.fromLTRB(16, 6, 16, 24),
      children: [
        Text(
          'Practice · Sample data',
          style: theme.textTheme.labelMedium?.copyWith(
            color: theme.colorScheme.primary,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 6),
        Text(page['title'], style: theme.textTheme.titleLarge),
        const SizedBox(height: 4),
        Text(
          page['subtitle'],
          style: theme.textTheme.bodyMedium?.copyWith(
            color: theme.colorScheme.onSurfaceVariant,
          ),
        ),
        if (steps != null) _PracticeProgress(steps['label']),
        const SizedBox(height: 14),
        for (final part in content)
          if (!navigation.contains(part) && part['label'] != 'Back') ...[
            if (part['kind'] == 'action' &&
                (textQuery.isEmpty ||
                    ([
                      part['label'],
                      ...part['text'],
                    ].join(' ').toLowerCase().contains(textQuery)) ||
                    !const [
                      'customers',
                      'transfers',
                      'send-customer',
                    ].contains(id)))
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: part == primary
                    ? FilledButton(
                        onPressed: () => visit(part['to']),
                        child: Text(part['label']),
                      )
                    : Card(
                        child: ListTile(
                          title: Text(part['label']),
                          subtitle: (part['text'] as List).length > 1
                              ? Text((part['text'] as List).skip(1).join(' · '))
                              : null,
                          trailing: const Icon(Icons.chevron_right),
                          onTap: () => visit(part['to']),
                        ),
                      ),
              )
            else if (part['kind'] == 'field' &&
                part['label'].toString().toLowerCase().contains('search'))
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: TextFormField(
                  key: ValueKey('$id-search'),
                  initialValue: searches[id],
                  decoration: InputDecoration(
                    labelText: part['label'],
                    prefixIcon: const Icon(Icons.search),
                  ),
                  onChanged: (v) => setState(() => searches[id] = v),
                ),
              )
            else if (part['kind'] == 'field' || part['kind'] == 'row')
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 7),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(child: Text(part['label'])),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        part['value'],
                        textAlign: TextAlign.end,
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                  ],
                ),
              )
            else if (part['kind'] == 'note')
              Container(
                margin: const EdgeInsets.symmetric(vertical: 8),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: Theme.of(c).colorScheme.surfaceContainerHighest,
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      part['label'],
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                    if (part['body'] != '') Text(part['body']),
                  ],
                ),
              )
            else if (part['kind'] == 'text')
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 5),
                child: Text(part['label'], style: theme.textTheme.bodyMedium),
              ),
          ],
        if (navigation.isNotEmpty)
          Wrap(
            spacing: 4,
            children: [
              for (final p in navigation)
                TextButton(
                  onPressed: () => visit(p['to']),
                  child: Text(p['label']),
                ),
            ],
          ),
      ],
    );
  }
}

class _PracticeProgress extends StatelessWidget {
  const _PracticeProgress(this.label);
  final String label;

  @override
  Widget build(BuildContext context) {
    final match = RegExp(r'^STEP (\d+) OF (\d+)$').firstMatch(label);
    if (match == null) return Text(label);
    final current = int.parse(match[1]!);
    final total = int.parse(match[2]!);
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Row(
        children: [
          Text(
            'Step $current of $total',
            style: theme.textTheme.labelMedium?.copyWith(
              color: theme.colorScheme.primary,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: LinearProgressIndicator(
              value: current / total,
              borderRadius: BorderRadius.circular(4),
              backgroundColor: theme.colorScheme.surfaceContainerHighest,
            ),
          ),
        ],
      ),
    );
  }
}
