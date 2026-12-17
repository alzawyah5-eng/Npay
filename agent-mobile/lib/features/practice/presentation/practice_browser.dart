import 'package:material_ui/material_ui.dart';

import '../../../core/agent_theme.dart';
import '../../../shared/npay_engraving.dart';
import '../../../shared/npay_icon.dart';
import 'practice_topics.dart';

class PracticeBrowser extends StatelessWidget {
  const PracticeBrowser({
    super.key,
    required this.catalog,
    required this.topic,
    required this.onTopic,
    required this.visit,
    required this.search,
  });

  final Map<String, dynamic> catalog;
  final PracticeTopic? topic;
  final ValueChanged<PracticeTopic> onTopic;
  final ValueChanged<String> visit;
  final TextEditingController search;

  String title(String id) => switch (id) {
    'login' => 'Sign in',
    'home' => 'Agent home',
    _ => catalog[id]['title'] as String,
  };

  Widget lessons(Iterable<String> ids) => Column(
    children: [
      for (final id in ids)
        ListTile(
          title: Text(title(id)),
          trailing: const Icon(Icons.chevron_right, size: 20),
          onTap: () => visit(id),
        ),
    ],
  );

  Iterable<Widget> results(String query) sync* {
    var found = false;
    final words = query.toLowerCase().split(RegExp(r'\s+'));
    for (final group in practiceTopics) {
      for (final section in group.sections.entries) {
        final matches = section.value.where((id) {
          final text = [
            group.title,
            section.key,
            title(id),
            catalog[id]['subtitle'],
            id,
          ].join(' ').toLowerCase();
          return words.every(text.contains);
        }).toList();
        if (matches.isEmpty) continue;
        found = true;
        yield _Heading(section.key);
        yield Card(clipBehavior: Clip.antiAlias, child: lessons(matches));
      }
    }
    if (!found) {
      yield const Padding(
        padding: EdgeInsets.symmetric(vertical: 24),
        child: Text('No matching scenarios. Try “ID”, “quote” or “top-up”.'),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final selected = topic;
    final theme = Theme.of(context);
    if (selected != null) {
      return ListView(
        key: PageStorageKey(selected.title),
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
        children: [
          Text(selected.title, style: theme.textTheme.titleLarge),
          const SizedBox(height: 6),
          Text(
            'Practice with sample data. No money moves.',
            style: theme.textTheme.bodyMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
          const SizedBox(height: 16),
          FilledButton.icon(
            onPressed: () => visit(selected.start),
            icon: const Icon(Icons.play_arrow_rounded),
            label: Text(switch (selected.start) {
              'customer-consent' => 'Register a customer',
              'send-customer' => 'Start a transfer',
              'transfers' => 'Open transfer history',
              'wallet' => 'Explore the wallet',
              'login' => 'Practice signing in',
              'support' => 'Open a support request',
              _ => title(selected.start),
            }),
          ),
          const _Heading('Jump to a scenario'),
          for (final section in selected.sections.entries)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Card(
                clipBehavior: Clip.antiAlias,
                child: ExpansionTile(
                  key: PageStorageKey(section.key),
                  shape: const Border(),
                  title: Text(
                    section.key,
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  children: [const Divider(height: 1), lessons(section.value)],
                ),
              ),
            ),
        ],
      );
    }
    return ValueListenableBuilder(
      valueListenable: search,
      builder: (context, value, _) {
        final query = value.text.trim();
        return ListView(
          key: const PageStorageKey('practice-browser'),
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          padding: const EdgeInsets.fromLTRB(16, 6, 16, 20),
          children: [
            TextField(
              controller: search,
              textInputAction: TextInputAction.search,
              decoration: InputDecoration(
                hintText: 'Find a scenario',
                prefixIcon: const Icon(Icons.search_rounded),
                isDense: true,
                suffixIcon: value.text.isEmpty
                    ? null
                    : IconButton(
                        tooltip: 'Clear search',
                        icon: const Icon(Icons.close_rounded),
                        onPressed: search.clear,
                      ),
              ),
            ),
            if (query.isNotEmpty)
              ...results(query)
            else ...[
              const SizedBox(height: 14),
              _Walkthrough(onTap: () => visit('send-customer')),
              const _Heading('Browse by topic'),
              Card(
                clipBehavior: Clip.antiAlias,
                child: Column(
                  children: [
                    for (final item in practiceTopics) ...[
                      if (item != practiceTopics.first)
                        const Divider(height: 1, indent: 58, endIndent: 16),
                      ListTile(
                        minTileHeight: 54,
                        minLeadingWidth: 30,
                        horizontalTitleGap: 12,
                        leading: NpayIcon(item.icon, size: 30),
                        title: Text(
                          item.title,
                          style: theme.textTheme.titleSmall?.copyWith(
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        trailing: const Icon(Icons.chevron_right, size: 20),
                        onTap: () => onTopic(item),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ],
        );
      },
    );
  }
}

class _Heading extends StatelessWidget {
  const _Heading(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 18, bottom: 10),
    child: Text(
      text,
      style: Theme.of(
        context,
      ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
    ),
  );
}

class _Walkthrough extends StatelessWidget {
  const _Walkthrough({required this.onTap});
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return ClipRRect(
      borderRadius: BorderRadius.circular(18),
      child: CustomPaint(
        painter: NpayEngraving.balance(
          night: theme.brightness == Brightness.dark,
        ),
        child: Material(
          type: MaterialType.transparency,
          child: InkWell(
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(18),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '6 STEPS',
                          style: theme.textTheme.labelMedium?.copyWith(
                            color: const Color(0xffb5ecc8),
                            fontWeight: FontWeight.w700,
                            letterSpacing: 1,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Practice a transfer',
                          style: theme.textTheme.titleLarge?.copyWith(
                            color: Colors.white,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Sample data only. No money moves.',
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: leaf,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 10),
                  const CircleAvatar(
                    backgroundColor: leaf,
                    foregroundColor: forest,
                    child: Icon(Icons.play_arrow_rounded),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
