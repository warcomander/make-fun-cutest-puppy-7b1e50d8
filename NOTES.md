# Cutest Puppy — build notes

## Design (judge: pairwise AI, weights = cuteness at first glance, craft, originality, theme fit)
- One centered puppy portrait, 1024×1024, warm cream/peach background so the
  puppy pops at thumbnail size.
- The "aww" engine: two huge glossy eyes (dark disc + big catchlight + small
  catchlight), raised brows, blush cheeks, pink bow, tongue peeking out.
- Floppy ears, forehead tuft, cream muzzle + chest, front paws with toe lines.
- Floating hearts + sparkles, soft pastel bokeh, gentle vignette.
- Everything drawn in code: ellipses/arcs/triangles/gradients on a float RGBA
  canvas, hand-rolled PNG encoder (zlib). No copied image, no network.

## Iterations
- v1: eyes half-covered by a "droopy lid" cap read as sleepy/grumpy; bow floated
  off the ear; hearts had a visible notch; paws melted into the chest.
- v2: lid cap replaced by a thin lash line (eyes wide open), bow moved onto the
  ear, hearts fixed (overlapping lobes + wide triangle), paws given a warm
  outline ring, ear shading softened.
- v3: nose highlight shrunk (was a grey smudge), stray heart moved clear of the ear.

## Verification
- Local render ~0.9 s, PNG 277 KB (< 1 MiB gate), 1024×1024.
- Determinism: two runs byte-identical (sha256 compared).
- Grader reproduction: docker run --network none, node22, /bot read-only,
  MAKEFUN_OUTPUT_DIR=/output — see verification log.
