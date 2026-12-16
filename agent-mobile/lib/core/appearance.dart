import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:material_ui/material_ui.dart';

class AppearanceCubit extends Cubit<ThemeMode> {
  AppearanceCubit() : super(ThemeMode.system);
  static const _storage = FlutterSecureStorage();
  static const _key = 'npay-agent-appearance';
  bool _selected = false;
  Future<void> _saving = Future.value();

  Future<void> restore() async {
    try {
      final value = await _storage.read(key: _key);
      if (!_selected && !isClosed) {
        emit(
          ThemeMode.values.firstWhere(
            (mode) => mode.name == value,
            orElse: () => ThemeMode.system,
          ),
        );
      }
    } on MissingPluginException {
      // The platform store is optional for an in-session preference.
    } on PlatformException {
      // A locked device store falls back to the system appearance.
    }
  }

  void select(ThemeMode mode) {
    _selected = true;
    emit(mode);
    _saving = _saving.then((_) async {
      try {
        await _storage.write(key: _key, value: mode.name);
      } on MissingPluginException {
        // The selection still applies for this session.
      } on PlatformException {
        // The selection still applies for this session.
      }
    });
  }
}

class AppearanceSelector extends StatefulWidget {
  const AppearanceSelector({super.key});

  @override
  State<AppearanceSelector> createState() => _AppearanceSelectorState();
}

class _AppearanceSelectorState extends State<AppearanceSelector> {
  static const _modes = [ThemeMode.light, ThemeMode.dark];
  static const _icons = [
    Icons.wb_sunny_outlined,
    Icons.dark_mode_outlined,
  ];
  static const _width = 104.0;
  double? _dragPosition;

  double positionFor(double x, TextDirection direction) {
    final slot = _width / _modes.length;
    final physical = ((x - slot / 2) / (_width - slot)).clamp(0.0, 1.0);
    return direction == TextDirection.rtl ? 1 - physical : physical;
  }

  @override
  Widget build(BuildContext context) {
    final selected = context.select((AppearanceCubit cubit) => cubit.state);
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final dark = theme.brightness == Brightness.dark;
    final direction = Directionality.of(context);
    final arabic = Localizations.localeOf(context).languageCode == 'ar';
    final labels = arabic ? ['فاتح', 'داكن'] : ['Light', 'Dark'];
    final effective = selected == ThemeMode.system
        ? (dark ? ThemeMode.dark : ThemeMode.light)
        : selected;
    final position = _dragPosition ?? _modes.indexOf(effective).toDouble();
    final active = position.round().clamp(0, _modes.length - 1);
    void choose(int index) {
      if (_modes[index] != selected) {
        context.read<AppearanceCubit>().select(_modes[index]);
      }
    }

    void dragTo(double x) {
      setState(() => _dragPosition = positionFor(x, direction));
    }

    return Semantics(
      container: true,
      label: arabic ? 'المظهر' : 'Appearance',
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4),
        child: Center(
          child: GestureDetector(
            onHorizontalDragStart: (event) => dragTo(event.localPosition.dx),
            onHorizontalDragUpdate: (event) => dragTo(event.localPosition.dx),
            onHorizontalDragEnd: (_) {
              if (_dragPosition != null) choose(_dragPosition!.round());
              setState(() => _dragPosition = null);
            },
            onHorizontalDragCancel: () => setState(() => _dragPosition = null),
            child: SizedBox(
              width: _width,
              height: 48,
              child: Stack(
                alignment: Alignment.center,
                children: [
                  Container(
                    height: 38,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(30),
                      border: Border.all(color: colors.outlineVariant),
                      gradient: LinearGradient(
                        begin: AlignmentDirectional.centerStart,
                        end: AlignmentDirectional.centerEnd,
                        colors: dark
                            ? const [
                                Color(0xff383627),
                                Color(0xff243b30),
                                Color(0xff1e3032),
                              ]
                            : const [
                                Color(0xfff6efdc),
                                Color(0xffe5efdf),
                                Color(0xffdbe8e5),
                              ],
                      ),
                    ),
                  ),
                  Row(
                    children: [
                      for (var index = 0; index < _modes.length; index++)
                        Expanded(
                          child: Semantics(
                            selected: effective == _modes[index],
                            child: IconButton(
                              tooltip: labels[index],
                              onPressed: () => choose(index),
                              icon: Icon(
                                _icons[index],
                                color: colors.onSurfaceVariant,
                                size: 19,
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                  IgnorePointer(
                    child: ExcludeSemantics(
                      child: AnimatedAlign(
                        alignment: AlignmentDirectional(position * 2 - 1, 0),
                        duration:
                            _dragPosition != null ||
                                MediaQuery.disableAnimationsOf(context)
                            ? Duration.zero
                            : const Duration(milliseconds: 180),
                        curve: Curves.easeOutCubic,
                        child: SizedBox(
                          width: _width / _modes.length,
                          child: Center(
                            child: DecoratedBox(
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                color: colors.primary,
                                boxShadow: const [
                                  BoxShadow(
                                    color: Color(0x33173d31),
                                    blurRadius: 4,
                                    offset: Offset(0, 1),
                                  ),
                                ],
                              ),
                              child: SizedBox.square(
                                dimension: 32,
                                child: Icon(
                                  _icons[active],
                                  color: colors.onPrimary,
                                  size: 19,
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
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
