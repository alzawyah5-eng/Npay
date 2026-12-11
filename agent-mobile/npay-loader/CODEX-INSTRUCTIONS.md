<!--
From Uiverse.io by Nawsome - https://uiverse.io/Nawsome/blue-dragon-70
MIT License, Copyright (c) Nawsome
-->

# Npay — animate the N itself

The user clarified that the actual N monogram must become the loader. Implement this corrected version for app startup and page/data loading.

## Required appearance and movement

- Use the actual N path supplied in the attached source.
- Divide that monogram into the nine supplied vector pieces. Each piece is a section of the N, not a square or a miniature logo.
- Show the complete N at rest, slide its pieces in horizontal and vertical steps, and reassemble the complete N.
- Use one four-second repeating cycle, CSS ease interpolation between poses, an assembled hold from 0–16%, moving pieces from 16–88%, and another assembled hold from 88–100%.
- Preserve all supplied vector coordinates and keyframe values. The choreography is adapted from the referenced loader to fit the N; the original box loader is superseded.
- On startup use the ivory N on evergreen. On light page surfaces use the green N. Keep the small Loading… label if the host screen needs it.
- Display only this animated N as the loading symbol. The earlier static full logo with a separate nine-square loader is not the requested design.

## Implementation

1. Inspect the actual repository, framework, app theme, current logo component and loading states.
2. Use the attached HTML and CSS as the complete motion reference. The preview HTML is self-contained and works without network assets or JavaScript.
3. For web, adapt it into the existing framework and style convention. All classes and keyframes are namespaced; the SVG uses no global IDs or clip-path references and supports multiple instances.
4. For Flutter, implement the same supplied path pieces and timed transforms natively. Use the project's pinned SDK and an AnimationController/CustomPainter or its existing animation convention. Do not use a WebView. Preserve the per-segment easing, motion stops and assembled holds.
5. Bind the startup version to actual initialization and the contained version to actual page/data requests. Keep existing error, timeout and retry behavior and remove the loader when loading ends. Do not add artificial loading delays.
6. Exclude the moving pieces from accessibility output and announce a single loading status. When reduced motion is requested, show the original uncut N without animation. Dispose controllers and respect visibility/lifecycle conventions.
7. Retain the two-line Uiverse/Nawsome attribution above at the top of every added loader source file.
8. Validate the rendered animation in the project's actual runtime, including the complete N, moving state, loop join, reduced-motion state and both loading placements. Report actual changed files and checks.

This is a source-code handoff. It has not been integrated into the application repository. The GIF preview is rendered directly from the same geometry, tracks and ease curve; it is not a recorded application run.
