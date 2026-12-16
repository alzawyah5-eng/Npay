# Npay operations icons

The v2 artwork pack is installed in `light_theme/` and `dark_theme/`. The
workspace `Icon` component uses the light art by default and selects the dark
art whenever the root element has `data-theme="dark"` or the `dark` class.
Admin-created outline symbols use `currentColor`, so they follow the active
theme foreground color.

The supplied illustrations cover the supported Npay operational concepts,
including customer support. Compact interface actions without a dedicated
illustration use inline outline symbols in `src/features/workspace/ui.tsx`:
home, customer list, Emirates ID front/back, rescan, gallery, profile, filter,
attachment, account details, privacy policy, terms, delete account, and guided
practice. The symbols use `currentColor` and follow the active theme.
