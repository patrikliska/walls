"""
Generates assets/manifest.json: every image `pnpm assets` makes, with its prompt, size and options.
Run from the repository root: python scripts/make_manifest.py
Edit the prompts here, never the JSON by hand.
"""
import json

STYLE = (
    "Stylized chunky cartoon 3D like a bright mobile strategy game, thick exaggerated proportions, saturated colors, "
    "glossy soft shading, soft daylight from the upper left, no text, no people."
)
BUILDING_FRAME = (
    "Isometric game sprite, classic 2:1 isometric angle seen from the south-east, a single late-medieval Central "
    "European building standing directly on the ground, clean readable silhouette, transparent background all around. "
    "No base, no plot, no soil slab, no ground tile and no lawn under it; at most a few small bushes, barrels or a "
    "short fence hugging its walls. No other buildings."
)
# Approved concept art: every new asset follows its look, so the pieces fit together on the map.
CONCEPT = "assets/reference/concept-valley.png"
CONCEPT_NOTE = (
    "The reference image is concept art of the whole game: match its art style, rendering, palette, saturation, "
    "lighting and isometric angle exactly, but draw only the single object described above, isolated, not a scene."
)

LEVELS = {
    1: "small and modest, timber and plaster",
    2: "a little larger, with a stone foundation",
    3: "larger, partly stone, with an added wing",
    4: "large and well built, stone walls, two storeys",
    5: "grand and prosperous, stone and fine timber, the biggest of its kind",
}

# Each type gets its own silhouette, so buildings tell apart on the map at a small zoom.
HOUSE = {
    "field": "a farm field: rows of golden grain inside a low wooden fence and a tiny open shed at one corner, flat with almost no height",
    "sawmill": "an open-sided timber sawmill shed on posts with a big saw blade, long piles of logs and stacks of planks, wide and low",
    "quarry": "a stone quarry: a stepped pit cut into grey rock, cut stone blocks and a wooden lifting crane, no buildings and no roofs at all",
    "mine": "a mine entrance cut into a small rocky hill, a timber-framed tunnel mouth, a wooden headframe tower and an ore cart on rails",
    "home": "a family dwelling house with a pitched roof, a chimney and flower boxes",
    "mill": "a grain windmill: a tall tapering tower of stone and timber with four big latticed wooden sails and a small cap roof, sacks of flour at its door, no water wheel and no water",
    "bakery": "a round whitewashed stone bakery shaped like a squat tower with a conical roof, a big domed brick bread oven attached to its side and an outdoor stall with loaves under a small canopy, no timber framing",
    "smelter": "not a house: an open-air iron smelter dominated by a massive tall square stone blast furnace tower with a glowing orange mouth, only a small open lean-to roof over the bellows, piles of ore and charcoal and a dark slag heap",
    "armory": "a squat fortified armory blockhouse of grey stone with thick walls, narrow arrow-slit windows, a crenellated parapet partly covered by a low hipped roof, an iron-bound gate, shields hung on the walls and spear racks by the door, no timber framing",
    "warehouse": "a long, low storage warehouse with large double doors, stacked barrels, crates and sacks along its side",
}
SHARED = {
    "town_hall": "a town hall with a tall clock and bell tower",
    "granary": "a tall public granary raised on stone pillars with a steep roof",
    "market": "an open covered market hall on wooden posts with striped awnings and stalls",
    "barracks": "a fortified stone barracks with a crenellated tower, a fenced training yard with dummies, and banners",
}
# Roof colors follow the approved design: own buildings red, other houses brown or grey, shared ones blue with a gold ridge.
VARIANTS = {
    "own": "with a red tiled roof (#C23B22)",
    "brown": "with a brown tiled roof",
    "grey": "with a grey slate roof",
}
SHARED_VARIANT = "with a deep blue roof (#2F4A6B) and a gold ridge line"
NO_ROOF = {"quarry"}
DERIVED = {"brown", "grey"}

TRIAL = {"home-1-own", "home-3-own", "mill-1-own", "bakery-1-own", "smelter-1-own", "armory-1-own",
         "warehouse-1-own", "sawmill-1-own", "field-1-own", "town_hall-1-shared"}

assets = []
def add(type_, level, variant, roof):
    id_ = f"{type_}-{level}-{variant}"
    entry = {
        "id": id_,
        "type": "building",
        "prompt": "\n".join([BUILDING_FRAME, f"{HOUSE.get(type_) or SHARED[type_]}, {LEVELS[level]}" + (f", {roof}" if roof else "")]),
        "size": {"width": 1024, "height": 1024},
        "path": f"assets/art/buildings/{id_}.png",
        "trim": True,
        "maxSize": 384,
    }
    if variant in DERIVED:
        entry = {"id": id_, "type": "building", "derive": {"from": f"{type_}-{level}-own", "recolor": variant},
                 "path": entry["path"], "prompt": "", "size": entry["size"]}
    else:
        entry["referencePath"] = CONCEPT
        entry["referenceNote"] = CONCEPT_NOTE
    assets.append(entry)

for type_ in HOUSE:
    for level in LEVELS:
        if type_ in NO_ROOF:
            # No roof to color: one variant; the plot outline shows the owner.
            add(type_, level, "own", "")
            continue
        for variant, roof in VARIANTS.items():
            add(type_, level, variant, roof)
for type_ in SHARED:
    for level in LEVELS:
        add(type_, level, "shared", SHARED_VARIANT)

# ---- The map: ground textures, wall masonry, gates and corner towers

# Ground stays calm and low in contrast, so the buildings stand out and the map is easy to read.
TEXTURE_FRAME = (
    "Seamless tileable ground texture for a cozy, friendly mobile city-building game, seen straight from above, flat "
    "orthographic top-down view, no perspective, no horizon, even lighting, no cast shadows, filling the whole square "
    "edge to edge, no objects. Soft and calm: smooth painted gradients with only gentle, large-scale variation, low "
    "contrast, little fine detail, no individual grass blades, no flowers, no clutter:"
)
GROUND = {
    "grass": "a soft fresh green meadow with subtle lighter and darker patches",
    "lawn": "a soft light green trimmed lawn, a little paler and warmer than a meadow, very even",
    "street": "a light warm grey cobblestone street of small rounded stones with soft shallow joints",
    "road": "a soft light sandy dirt path, warm beige, with a few faint smoother patches",
    "square": "pale cream sandstone paving slabs in a regular grid with thin soft joints",
}
WALL_LEVELS = {
    1: "rough grey stone with simple square merlons",
    2: "grey stone with neat square merlons",
    3: "dressed light grey stone with crenellations and a wooden walkway roof edge",
    4: "dressed light grey stone with crenellations and small arrow slits",
    5: "fine light grey ashlar stone with crenellations, arrow slits and a decorative cornice",
}
WALL_FRAME = (
    "One long straight section of a crenellated city wall, about three times as long as it is tall, running "
    "diagonally from the upper left to the lower right of the image along the isometric axis, with many small, evenly "
    "spaced merlons all the same size along its whole length, a plain even stone face without brackets, windows or "
    "buttresses, both ends cut off flat and straight, the long face towards the viewer at the lower left. No towers, "
    "no gate, no ground under it."
)
WALL_NOTE = (
    "Match the short wall stubs on both sides of the reference gatehouse exactly: the same stone blocks, color, "
    "merlon shape and size, wall thickness, height relative to the merlons, lighting and isometric angle. Draw only "
    "the wall section described, no gatehouse and no towers."
)
SHARED_ROOF = "deep blue roofs (#2F4A6B) with gold ridge lines and gold finials, grey stone matching a city wall"
SPRITE_FRAME = (
    "Isometric game sprite, classic 2:1 isometric angle seen from the south-east, standing alone with no ground plot "
    "and no grass under it, transparent background all around."
)
GATE_FRAME = (
    "A city gatehouse standing alone, its two towers side by side along a line from the upper left to the lower "
    "right of the image, with no wall attached on either side: the gatehouse ends at the outer faces of its towers. "
    "The gate passage faces the viewer at the lower left and runs through to the upper right."
)
# The first gates had short wall stubs painted on both sides, which stood out over the wall tiles; the gates are
# redrawn from them without the stubs, and the wall tiles were made to match those stubs.
GATE_NOTE = (
    "The reference image is this very gatehouse: redraw it identically, the same towers, roofs, gate, banners, stone, "
    "colors, lighting, angle and proportions, but remove the short pieces of wall sticking out on both sides, so the "
    "gatehouse ends at its towers."
)
GATE_LEVELS = {
    1: "a simple gate: two squat towers of rough stone flanking a heavy wooden gate",
    2: "a stone gate with two square towers and a wooden gate with iron bands",
    3: "a stone gatehouse with two round towers, a portcullis and a covered wall walk above the passage",
    4: "a strong stone gatehouse with two tall round towers, a portcullis, crenellations and arrow slits",
    5: "a mighty fortified gatehouse with two tall round towers, machicolations, crenellations, banners and a portcullis",
}
TOWER_FRAME = "A single round corner tower of a city wall, no wall attached."
TOWER_LEVELS = {
    1: "squat, of rough stone, with a wooden top platform under a small conical roof",
    2: "taller, of rough stone, with a conical roof",
    3: "tall, of stone, with crenellations under a conical roof",
    4: "tall, of dressed stone, with machicolations and a tall conical roof",
    5: "very tall and grand, of dressed stone, with machicolations, a tall pointed roof and a banner",
}

for name, text in GROUND.items():
    assets.append({
        "id": f"ground-{name}", "type": "ground", "prompt": f"{TEXTURE_FRAME} {text}.",
        "size": {"width": 1024, "height": 1024}, "path": f"assets/art/map/ground-{name}.png",
        "background": "opaque", "reference": False, "maxSize": 768,
    })
for level, text in GATE_LEVELS.items():
    assets.append({
        "id": f"gate-{level}", "type": "gate", "prompt": "\n".join([SPRITE_FRAME, GATE_FRAME, f"{text}, {SHARED_ROOF}."]),
        "size": {"width": 1024, "height": 1024}, "path": f"assets/art/map/gate-{level}.png", "trim": True, "maxSize": 768,
        "referencePath": f"assets/reference/gates/gate-{level}.png", "referenceNote": GATE_NOTE,
    })
for level, text in TOWER_LEVELS.items():
    assets.append({
        "id": f"tower-{level}", "type": "tower", "prompt": "\n".join([SPRITE_FRAME, f"{TOWER_FRAME} It is {text}, {SHARED_ROOF}."]),
        "size": {"width": 1024, "height": 1024}, "path": f"assets/art/map/tower-{level}.png", "trim": True, "maxSize": 384,
    })

# Wall sections follow the gate of their level, so the wall matches the stubs painted on the gate.
for level, text in WALL_LEVELS.items():
    assets.append({
        "id": f"wall-{level}", "type": "wall", "prompt": "\n".join([SPRITE_FRAME, f"{WALL_FRAME} It is {text}."]),
        "size": {"width": 1536, "height": 1024}, "path": f"assets/art/map/wall-{level}.png",
        "trim": True, "maxSize": 512, "referencePath": f"assets/reference/gates/gate-{level}.png", "referenceNote": WALL_NOTE, "align": "wall-tile",
    })
# Level 1 of the fortifications (M8): every city starts without walls and raises a wooden palisade first, with
# wooden gates and watchtowers; stone comes from level 2. The palisade follows its gate like the stone walls do.
PALISADE_WOOD = "of thick logs of warm brown wood, bound with rope, no stone"
assets.append({
    "id": "gate-palisade", "type": "gate",
    "prompt": "\n".join([SPRITE_FRAME, GATE_FRAME,
        "A simple wooden gate of a frontier settlement: two square wooden watchtowers on log stilts with small plank "
        "platforms and low pointed shingle roofs, flanking a heavy double gate of vertical logs with iron bands, "
        "everything " + PALISADE_WOOD + "."]),
    "size": {"width": 1024, "height": 1024}, "path": "assets/art/map/gate-palisade.png", "trim": True, "maxSize": 768,
    "referencePath": CONCEPT, "referenceNote": CONCEPT_NOTE,
})
assets.append({
    "id": "tower-palisade", "type": "tower",
    "prompt": "\n".join([SPRITE_FRAME,
        "A single wooden corner watchtower of a palisade, no wall attached: a square tower of logs on four log stilts "
        "with a small plank platform, a low railing and a low pointed shingle roof, " + PALISADE_WOOD + "."]),
    "size": {"width": 1024, "height": 1024}, "path": "assets/art/map/tower-palisade.png", "trim": True, "maxSize": 384,
    "referencePath": CONCEPT, "referenceNote": CONCEPT_NOTE,
})
assets.append({
    "id": "wall-palisade", "type": "wall",
    "prompt": "\n".join([SPRITE_FRAME,
        "One long straight section of a wooden palisade, about three times as long as it is tall, running diagonally "
        "from the upper left to the lower right of the image along the isometric axis: a single row of upright logs "
        "all the same thickness and height, each with a sharpened pointed top, evenly spaced along the whole length, "
        "bound together by two horizontal ropes, both ends cut off flat and straight, the long face towards the "
        "viewer at the lower left. No towers, no gate, no ground under it."]),
    "size": {"width": 1536, "height": 1024}, "path": "assets/art/map/wall-palisade.png",
    "trim": True, "maxSize": 512, "referencePath": "assets/art/map/gate-palisade.png",
    "referenceNote": "Match the logs of the reference gate exactly: the same wood, color, log thickness, pointed tops, "
        "ropes, lighting and isometric angle. Draw only the palisade section described, no gate and no towers.",
    "align": "wall-tile",
})
DECOR = {
    "tree-1": "a round leafy deciduous tree with a chunky cartoon crown of bright fresh green and a short brown trunk",
    "tree-2": "a large broad leafy deciduous tree with a lumpy round crown in a slightly deeper green",
    "tree-3": "a small apple tree with a round green crown dotted with red apples",
    "pine-1": "a tall conical pine tree in deep green, made of stacked chunky layers",
    "pine-2": "a short plump conical fir tree in deep green",
    "bush-1": "a small round green bush",
    "bush-2": "a low cluster of green bushes with tiny white and yellow flowers",
    "rock-1": "a small cluster of two rounded grey boulders with a little moss",
    "flowers-1": "small low cluster of wildflowers with green leaves, red poppies, white daisies and yellow buttercups, a plant only",
    "construction": "building site of a small house: a half-built timber frame on a stone foundation, wooden scaffolding with ladders, a small wooden treadwheel crane, stacks of planks and cut stone blocks",
    "stall": "small medieval market stall: a wooden counter under a striped red and cream awning, with crates of vegetables, apples and bread",
    "lamp": "single wrought iron street lantern with a warm glowing light on a slim dark wooden post",
    "fountain": "large round stone town fountain with a small statue on a column in the middle, clear blue water in a wide basin with a carved stone rim and a few flower pots around it",
}
for name, text in DECOR.items():
    assets.append({
        "id": f"decor-{name}", "type": "decor", "prompt": " ".join([SPRITE_FRAME, f"A single {text}."]),
        "size": {"width": 1024, "height": 1024}, "path": f"assets/art/map/decor-{name}.png",
        "trim": True, "maxSize": 256, "referencePath": CONCEPT, "referenceNote": CONCEPT_NOTE,
    })
assets.append({
    "id": "ground-moat", "type": "ground",
    "prompt": (
        "Seamless tileable texture of a straight castle moat seen exactly from above, flat orthographic top-down view, "
        "no perspective, no horizon, even soft lighting. The water channel runs straight from the left edge to the "
        "right edge and fills the middle half of the image height: calm deep teal-green water, darker along its edges, "
        "a few soft ripples and lily pads. Along both sides a narrow bank of rounded grey stones edged with lush grass "
        "and a few reeds, the top and bottom quarters of the image plain soft green grass. Tileable left to right."
    ),
    "size": {"width": 1536, "height": 1024}, "path": "assets/art/map/ground-moat.png",
    "background": "opaque", "maxSize": 768, "referencePath": CONCEPT,
    "referenceNote": "Match only the colors and painting style of the moat and grass in the reference image; the result is a flat top-down texture.",
})
# The bridge before each gate lies flat on the moat like the moat itself, so it always runs exactly along the road.
assets.append({
    "id": "ground-bridge", "type": "ground",
    "prompt": (
        "Texture of a sturdy wooden bridge deck seen exactly from above, flat orthographic top-down view, no "
        "perspective, even soft lighting, filling the whole image edge to edge with nothing around it. Warm brown "
        "wooden planks run from the left edge to the right edge, laid side by side from the top of the image to the "
        "bottom, with iron nails and slightly varied tones. Along the left and the right edge a thick darker wooden "
        "beam with a railing seen from above, its posts as small squares."
    ),
    "size": {"width": 1024, "height": 1024}, "path": "assets/art/map/ground-bridge.png",
    "background": "opaque", "maxSize": 512, "referencePath": CONCEPT,
    "referenceNote": "Match only the colors and painting style of the wooden bridges in the reference image; the result is a flat top-down texture.",
})
# Anchor first: the first trial asset sets the style every other image follows.
assets.sort(key=lambda a: (0 if a["id"] == "home-1-own" else 1 if a.get("trial") else 2))
manifest = {
    "style": STYLE,
    "anchor": "home-1-own",
    "trialApproved": True,
    "assets": assets,
}
with open("assets/manifest.json", "w", encoding="utf-8", newline="\n") as f:
    json.dump(manifest, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(len(assets), "assets,", sum(1 for a in assets if a.get("trial")), "trial")
