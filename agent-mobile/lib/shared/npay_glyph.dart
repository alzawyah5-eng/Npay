import 'package:material_ui/material_ui.dart';

/// Small outline symbols for actions that do not have a dedicated Npay
/// illustration. Colors follow the active light/dark theme.
enum NpayGlyphName {
  home,
  customers,
  idFront,
  idBack,
  scanAgain,
  gallery,
  profile,
  filter,
  attachment,
  accountDetails,
  contactSupport,
  privacy,
  terms,
  deleteAccount,
  guidedPractice,
}

class NpayGlyph extends StatelessWidget {
  const NpayGlyph(this.name, {super.key, this.size = 22});

  final NpayGlyphName name;
  final double size;

  @override
  Widget build(BuildContext context) {
    final color = Theme.of(context).colorScheme.primary;
    final icon = switch (name) {
      NpayGlyphName.home => Icons.home_outlined,
      NpayGlyphName.customers => Icons.people_outline,
      NpayGlyphName.idFront || NpayGlyphName.idBack => Icons.badge_outlined,
      NpayGlyphName.scanAgain => Icons.document_scanner,
      NpayGlyphName.gallery => Icons.photo_library_outlined,
      NpayGlyphName.profile => Icons.account_circle_outlined,
      NpayGlyphName.filter => Icons.filter_list_outlined,
      NpayGlyphName.attachment => Icons.attach_file,
      NpayGlyphName.accountDetails => Icons.assignment_ind_outlined,
      NpayGlyphName.contactSupport => Icons.headset_mic_outlined,
      NpayGlyphName.privacy => Icons.privacy_tip_outlined,
      NpayGlyphName.terms => Icons.description_outlined,
      NpayGlyphName.deleteAccount => Icons.person_remove_outlined,
      NpayGlyphName.guidedPractice => Icons.school_outlined,
    };

    if (name != NpayGlyphName.idFront && name != NpayGlyphName.idBack) {
      return Icon(icon, size: size, color: color);
    }

    return SizedBox(
      width: size + 5,
      height: size + 5,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          Center(child: Icon(icon, size: size, color: color)),
          Positioned(
            right: -2,
            top: -2,
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: Theme.of(context).colorScheme.surfaceContainerHighest,
                shape: BoxShape.circle,
              ),
              child: Padding(
                padding: const EdgeInsets.all(2),
                child: Text(
                  name == NpayGlyphName.idFront ? 'F' : 'B',
                  style: TextStyle(
                    color: color,
                    fontWeight: FontWeight.w800,
                    fontSize: size * .32,
                    height: 1,
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
