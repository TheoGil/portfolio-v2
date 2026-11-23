# "Théo" text animation pipeline

The hero title animation (`.its-a-me`, played by `src/its-a-me.ts`) comes from an
After Effects comp by a motion designer. Its Lottie export misses most of the
deformations (CC Bend It, Bulge, Transform effects driven by expressions), so the
rig is re-implemented here and baked into `src/its-a-me.data.json`.

## Sources (this folder)

- `Text Animation.json`: Bodymovin (Lottie) export of the comp
- `Hero_Text_5.webm`: AE render, the reference for fitting/checking
- `rig-expressions.json`: rig settings extracted from the AE project (`.aep`,
  not in the repo: Bodymovin doesn't export the effect expressions)

## Scripts

```sh
# after a new AE export: re-extract the rig settings from the .aep
node tools/text-anim/aep.mjs "<path to .aep>" --rig   # -> rig-expressions.json

# bake the site data (add --check to score the result against the video)
yarn bake:its-a-me

# frame by frame comparison against the video (IoU per glyph)
node tools/text-anim/fit.mjs [T H E O]

# visual comparison page: `yarn dev`, then /tools/text-anim/preview.html
node tools/text-anim/build-preview.mjs
```

## Files

- `lottie.mjs`: minimal Lottie evaluator (easing, motion paths, parenting)
- `rig.mjs`: CC Bend It, Bulge, squash & stretch and bounce expressions
- `scene.mjs`: which layers make each glyph, mattes, Bodymovin export fixes
- `geometry.mjs`: cubic paths helpers, rasterizer used for scoring
- `aep.mjs`: reads expressions out of the `.aep` binary
- `bake.mjs`: writes the compact data file (format documented in the file)
- `fit.mjs`, `build-preview.mjs`, `preview.html`: checks against the video

Empirical bits (measured against the video, see comments): CC Bend It angle
factor (1.8°/unit), Bulge falloff, squash pin x, landing keyframes easing.
